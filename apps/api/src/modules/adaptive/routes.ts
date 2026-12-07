/** Adaptive learning routes: the skill graph, fitted knowledge tracing, adaptive paths and the placement diagnostic. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  AddPrerequisiteRequest,
  AnswerDiagnosticRequest,
  QuizContent,
  gradeQuestion,
  toPublicQuestion,
  type CoursePath,
  type DiagnosticStep,
  type PlanItem,
  type Skill,
  type TodayPlan,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { can, requirePermission, type Claims } from "../../auth/plugin.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import * as catalog from "../catalog/repo.js";
import { ancestors, loadMastery, loadSkillClosure, planForCourse } from "../../adaptive/graph.js";
import { recordEvidence, type Placement } from "../../adaptive/mastery.js";
import { topoOrder } from "../../adaptive/planner.js";
import { notifyMastery } from "../../adaptive/consumer.js";
import { fitTenantSkills } from "../../adaptive/fitting.js";
import { audit } from "../../compliance/audit.js";

const IdParams = z.object({ id: z.uuid() });
const PrereqParams = z.object({ id: z.uuid(), prerequisiteId: z.uuid() });

/** At most this many "next" items per course make it onto today's plan. */
const PLAN_NEXT_PER_COURSE = 2;
const PLAN_MAX_ITEMS = 8;

async function visibleCourse(tx: Tx, user: Claims, id: string) {
  const course = await catalog.getCourse(tx, id);
  if (!course || (!can(user, "teach") && !(await catalog.canAccess(tx, id, user.sub)))) throw notFound("course");
  return course;
}

/** One diagnostic probe: a skill and the quiz question that tests it. */
interface Probe {
  skillKey: string;
  name: string;
  learningObjectId: string;
  questionId: string;
  /** Course skills this one transitively builds on. */
  buildsOn: string[];
}

interface DiagnosticState {
  queue: Probe[];
  placement: DiagnosticStep["placement"];
  answered: number;
}

async function diagnosticStep(tx: Tx, sessionId: string, state: DiagnosticState): Promise<DiagnosticStep> {
  const probe = state.queue[0];
  let question: DiagnosticStep["question"] = null;
  if (probe) {
    const lo = await catalog.getLearningObject(tx, probe.learningObjectId);
    const q = lo && QuizContent.safeParse(lo.content).data?.questions.find((x) => x.id === probe.questionId);
    if (!q) throw new HttpError(409, "diagnostic_stale", "the course changed during the diagnostic; start again");
    question = { ...toPublicQuestion(q), skillName: probe.name };
  }
  return {
    sessionId,
    done: !probe,
    question,
    placement: probe ? [] : state.placement,
    progress: { answered: state.answered, remaining: state.queue.length },
  };
}

/** What the adaptive route groups share, built once per registration. */
function adaptiveContext(app: FastifyInstance, { sql, hub }: { sql: Sql; hub: RealtimeHub }) {
  const authed = { preHandler: [app.authenticate] };
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  return { sql, hub, authed, authoring };
}

type AdaptiveContext = ReturnType<typeof adaptiveContext>;

/** The skill graph: skills, their prerequisites and the learner's mastery. */
function registerSkillGraphRoutes(app: FastifyInstance, shared: AdaptiveContext): void {
  const { sql, authed, authoring } = shared;
  // ── Skill graph ──────────────────────────────────────────────────────────

  app.get("/v1/skills", authed, async (req) => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<Skill[]>`
      select s.id, s.key, s.name,
             coalesce(array_agg(p.prerequisite_id order by p.prerequisite_id) filter (where p.prerequisite_id is not null), '{}') as prerequisite_ids
      from skills s left join skill_prerequisites p on p.skill_id = s.id
      group by s.id order by s.key
    `,
    );
    return { skills: rows.map((r) => ({ id: r.id, key: r.key, name: r.name, prerequisiteIds: r.prerequisiteIds })) };
  });

  app.post("/v1/skills/:id/prerequisites", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { prerequisiteId } = parseBody(AddPrerequisiteRequest, req.body);
    if (prerequisiteId === id) throw new HttpError(400, "self_prerequisite", "a skill cannot be its own prerequisite");
    const tenantId = req.user.tid;
    await withTenant(sql, { tenantId }, async (tx) => {
      // Serialise graph edits so two concurrent edges cannot close a cycle together.
      await tx`select pg_advisory_xact_lock(hashtext('skill-graph:' || ${tenantId}))`;
      const found = await tx`select id from skills where id in ${tx([id, prerequisiteId])}`;
      if (found.length !== 2) throw notFound("skill");
      const [cycle] = await tx`
        with recursive below (id) as (
          select prerequisite_id from skill_prerequisites where skill_id = ${prerequisiteId}
          union
          select p.prerequisite_id from skill_prerequisites p join below b on b.id = p.skill_id
        )
        select 1 from below where id = ${id}
      `;
      if (cycle) throw new HttpError(409, "cycle", "that prerequisite already builds on this skill");
      await tx`
        insert into skill_prerequisites (tenant_id, skill_id, prerequisite_id)
        values (${tenantId}, ${id}, ${prerequisiteId}) on conflict do nothing
      `;
    });
    return reply.status(204).send();
  });

  app.delete("/v1/skills/:id/prerequisites/:prerequisiteId", authoring, async (req, reply) => {
    const { id, prerequisiteId } = PrereqParams.parse(req.params);
    await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx`
      delete from skill_prerequisites where skill_id = ${id} and prerequisite_id = ${prerequisiteId}
    `,
    );
    return reply.status(204).send();
  });

  app.get("/v1/me/mastery", authed, async (req) => {
    const user = req.user;
    const mastery = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const skills = await tx<{ id: string; key: string; name: string }[]>`
        select s.id, s.key, s.name from skills s join mastery m on m.skill_id = s.id and m.user_id = ${user.sub} order by s.key
      `;
      return loadMastery(
        tx,
        user.sub,
        skills.map((s) => ({ ...s, prerequisiteKeys: [] })),
      );
    });
    return { mastery };
  });
}

/** Fitted knowledge tracing: fitting the organisation's skill parameters and reading them. */
function registerFittingRoutes(app: FastifyInstance, shared: AdaptiveContext): void {
  const { sql } = shared;
  // ── Fitted knowledge tracing ────────────────────────────────────────────

  app.post("/v1/admin/skills/fit", { preHandler: [app.authenticate, requirePermission("manageOrg")] }, async (req) => {
    const user = req.user;
    const skills = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const report = await fitTenantSkills(tx, user.tid);
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "model.fitted",
        details: { skills: report.length, fitted: report.filter((r) => r.fitted).length },
      });
      return report;
    });
    return { skills };
  });

  app.get("/v1/admin/skills/params", { preHandler: [app.authenticate, requirePermission("teach")] }, async (req) => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<
        {
          key: string;
          name: string;
          pInit: number;
          pLearn: number;
          pSlip: number;
          pGuess: number;
          learners: number;
          observations: number;
          fittedAt: Date;
        }[]
      >`
      select s.key, s.name, p.p_init, p.p_learn, p.p_slip, p.p_guess, p.learners, p.observations, p.fitted_at
      from skill_bkt_params p join skills s on s.id = p.skill_id order by s.key
    `,
    );
    return {
      params: rows.map((r) => ({
        key: r.key,
        name: r.name,
        init: r.pInit,
        learn: r.pLearn,
        slip: r.pSlip,
        guess: r.pGuess,
        learners: r.learners,
        observations: r.observations,
        fittedAt: r.fittedAt.toISOString(),
      })),
    };
  });
}

/** Adaptive paths: a course's path and today's plan across courses. */
function registerPathRoutes(app: FastifyInstance, shared: AdaptiveContext): void {
  const { sql, authed } = shared;
  // ── Adaptive paths ──────────────────────────────────────────────────────

  app.get("/v1/courses/:id/path", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const path = await withTenant(sql, { tenantId: user.tid }, async (tx): Promise<CoursePath> => {
      const course = await visibleCourse(tx, user, id);
      const plan = await planForCourse(tx, user.sub, course);
      return { courseId: id, items: plan.items, mastery: plan.mastery };
    });
    return { path };
  });

  /** Today across courses: every due review, then the next steps of each course in progress. */
  app.get("/v1/me/plan", authed, async (req) => {
    const user = req.user;
    const plan = await withTenant(sql, { tenantId: user.tid }, async (tx): Promise<TodayPlan> => {
      const courses = await tx<{ id: string }[]>`
        select distinct c.id, c.published_at from courses c
        join course_modules m on m.course_id = c.id
        join learning_objects lo on lo.module_id = m.id
        where c.status = 'published' and course_access(c.id, ${user.sub}) and (
          exists (select 1 from lo_progress p where p.learning_object_id = lo.id and p.user_id = ${user.sub})
          or exists (select 1 from mastery ms join skills s on s.id = ms.skill_id
                     where ms.user_id = ${user.sub} and s.key = any (lo.skill_tags))
        )
        order by c.published_at desc
        limit 20
      `;
      const reviews: PlanItem[] = [];
      const next: PlanItem[] = [];
      for (const { id } of courses) {
        const course = (await catalog.getCourse(tx, id))!;
        const { items } = await planForCourse(tx, user.sub, course);
        const tag = { courseId: id, courseTitle: course.title };
        reviews.push(...items.filter((i) => i.reason === "review").map((i) => ({ ...i, ...tag })));
        next.push(
          ...items
            .filter((i) => i.reason === "next")
            .slice(0, PLAN_NEXT_PER_COURSE)
            .map((i) => ({ ...i, ...tag })),
        );
      }
      return { items: [...reviews, ...next].slice(0, PLAN_MAX_ITEMS) };
    });
    return { plan };
  });
}

/** The placement diagnostic (HLD §9.1): starting it and answering its questions. */
function registerDiagnosticRoutes(app: FastifyInstance, shared: AdaptiveContext): void {
  const { sql, hub, authed } = shared;
  // ── Placement diagnostic (HLD §9.1) ─────────────────────────────────────

  app.post("/v1/courses/:id/diagnostic", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const step = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const course = await visibleCourse(tx, user, id);
      const los = course.modules.flatMap((m) => m.learningObjects);
      const courseKeys = [...new Set(los.flatMap((lo) => lo.skillTags))];
      const skills = await loadSkillClosure(tx, courseKeys);
      const used = new Set<string>();
      const queue: Probe[] = [];
      // One probe per skill, foundations first, each from a quiz tagged with that skill.
      for (const key of topoOrder(skills).filter((k) => courseKeys.includes(k))) {
        for (const lo of los.filter((l) => l.type === "quiz" && l.skillTags.includes(key))) {
          const q = QuizContent.safeParse(lo.content).data?.questions.find((x) => !used.has(`${lo.id}/${x.id}`));
          if (!q) continue;
          used.add(`${lo.id}/${q.id}`);
          const buildsOn = [...ancestors(skills, key)].filter((k) => courseKeys.includes(k));
          queue.push({
            skillKey: key,
            name: skills.find((s) => s.key === key)!.name,
            learningObjectId: lo.id,
            questionId: q.id,
            buildsOn,
          });
          break;
        }
      }
      if (!queue.length)
        throw new HttpError(409, "no_diagnostic", "this course has no tagged quiz questions to place you with");
      const state: DiagnosticState = { queue, placement: [], answered: 0 };
      const [row] = await tx<{ id: string }[]>`
        insert into diagnostic_sessions (tenant_id, user_id, course_id, state)
        values (${user.tid}, ${user.sub}, ${id}, ${tx.json(state as never)})
        returning id
      `;
      return diagnosticStep(tx, row!.id, state);
    });
    return reply.status(201).send({ step });
  });

  app.post("/v1/diagnostics/:id/answer", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { optionIds } = parseBody(AnswerDiagnosticRequest, req.body);
    const user = req.user;
    const { step, changed } = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [session] = await tx<{ state: DiagnosticState; status: string }[]>`
        select state, status from diagnostic_sessions where id = ${id} and user_id = ${user.sub} for update
      `;
      if (!session) throw notFound("diagnostic");
      if (session.status === "done") throw new HttpError(409, "diagnostic_done", "this diagnostic is already finished");
      const state = session.state;
      const probe = state.queue.shift()!;
      const lo = await catalog.getLearningObject(tx, probe.learningObjectId);
      const question = lo && QuizContent.safeParse(lo.content).data?.questions.find((x) => x.id === probe.questionId);
      if (!question)
        throw new HttpError(409, "diagnostic_stale", "the course changed during the diagnostic; start again");
      const correct = gradeQuestion(question, optionIds);
      state.answered++;

      const placed: { key: string; result: Placement }[] = [
        { key: probe.skillKey, result: correct ? "known" : "learning" },
      ];
      if (!correct) {
        // Whatever builds on a skill the learner does not know yet is not worth testing now.
        for (const later of state.queue.filter((p) => p.buildsOn.includes(probe.skillKey)))
          placed.push({ key: later.skillKey, result: "skipped" });
        state.queue = state.queue.filter((p) => !p.buildsOn.includes(probe.skillKey));
      }
      const changed = [];
      for (const p of placed) {
        const name =
          p.key === probe.skillKey
            ? probe.name
            : ((await tx<{ name: string }[]>`select name from skills where key = ${p.key}`)[0]?.name ?? p.key);
        state.placement.push({ skillKey: p.key, name, result: p.result });
        changed.push(
          ...(await recordEvidence(tx, {
            tenantId: user.tid,
            userId: user.sub,
            skillKeys: [p.key],
            correct: p.result === "known",
            source: "diagnostic",
            placement: p.result,
          })),
        );
      }
      const done = state.queue.length === 0;
      await tx`
        update diagnostic_sessions set state = ${tx.json(state as never)},
          status = ${done ? "done" : "active"}, completed_at = ${done ? new Date() : null}
        where id = ${id}
      `;
      return { step: await diagnosticStep(tx, id, state), changed };
    });
    await notifyMastery(hub, user.tid, user.sub, changed);
    return { step };
  });
}

/** Registers the adaptive learning routes on the app. */
export async function adaptiveRoutes(app: FastifyInstance, deps: { sql: Sql; hub: RealtimeHub }) {
  const shared = adaptiveContext(app, deps);
  registerSkillGraphRoutes(app, shared);
  registerFittingRoutes(app, shared);
  registerPathRoutes(app, shared);
  registerDiagnosticRoutes(app, shared);
}
