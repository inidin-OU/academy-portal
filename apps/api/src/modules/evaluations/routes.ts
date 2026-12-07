/** Evaluations of courses and live sessions: answering them, their forms, campaigns and results. */
import type { FastifyInstance } from "fastify";
import type postgres from "postgres";
import { z } from "zod";
import {
  EvaluationCampaignInput,
  EvaluationFormInput,
  ReviseEvaluationForm,
  SubmitEvaluation,
  type EvaluationCampaignView,
  type EvaluationInvitation,
  type EvaluationOptions,
  type EvaluationQuestion,
  type EvaluationResult,
  type Role,
} from "@academy/contracts";
import { can, rolesInForce, sessionScope, type Claims, type SessionScope } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";

const Id = z.object({ id: z.uuid() });
interface CampaignRow {
  id: string;
  formVersionId: string;
  title: string;
  version: number;
  questions: EvaluationQuestion[];
  targetTitle: string;
  courseId: string | null;
  sessionId: string | null;
  minResponses: number;
  openedAt: Date;
  closedAt: Date | null;
}
const view = (r: CampaignRow): EvaluationCampaignView => ({
  id: r.id,
  formVersionId: r.formVersionId,
  title: r.title,
  version: r.version,
  targetTitle: r.targetTitle,
  courseId: r.courseId,
  sessionId: r.sessionId,
  minResponses: r.minResponses,
  openedAt: r.openedAt.toISOString(),
  closedAt: r.closedAt?.toISOString() ?? null,
});
const projection = (
  tx: Tx,
) => tx`select e.*, v.title, v.version, v.questions, coalesce(c.title, s.title) as target_title
  from evaluation_campaigns e join evaluation_form_versions v on v.id = e.form_version_id
  left join courses c on c.id = e.course_id left join live_sessions s on s.id = e.session_id`;
const owned = (tx: Tx, user: Claims) =>
  can(user, "manageOrg") ? tx`true` : tx`(c.created_by = ${user.sub} or s.host_id = ${user.sub})`;

/** Current roles on every access; the tenant lock serialises submission with erasure. */
async function actor(tx: Tx, user: Claims, session: SessionScope, teaching = false): Promise<Claims> {
  await tx`select id from tenants where id = ${user.tid} for share`;
  const [row] = await tx<{ roles: Role[] }[]>`select roles from users where id = ${user.sub}
    and erased_at is null and suspended_at is null`;
  if (!row) throw forbidden();
  // Today's roles within the session's, without administration while it is paused (ADR 0076).
  const current = { ...user, roles: rolesInForce(row.roles, session) };
  // Trainers run evaluations of what they teach; administrators those of the organisation (ADR 0056).
  if (teaching && !can(current, "teach") && !can(current, "manageOrg")) throw forbidden();
  return current;
}
async function campaign(tx: Tx, user: Claims, id: string): Promise<CampaignRow> {
  const [row] = await tx<CampaignRow[]>`${projection(tx)} where e.id = ${id} and ${owned(tx, user)}`;
  if (!row) throw notFound("evaluation");
  return row;
}
/** Repairs the case where two final lessons commit concurrently and neither sees the other. */
async function reconcileMine(tx: Tx, user: Claims) {
  await tx`insert into evaluation_invitations(tenant_id, campaign_id, user_id)
    select ${user.tid}, e.id, ${user.sub} from evaluation_campaigns e
    left join courses c on c.id = e.course_id
    where e.closed_at is null and (
      (c.status = 'published' and course_completed_at(c.id, ${user.sub}) >= e.opened_at)
      or exists(select 1 from live_attendance_marks m where m.session_id = e.session_id
        and m.user_id = ${user.sub} and m.status = 'present' and m.confirmed_at >= e.opened_at)
    ) on conflict do nothing`;
}

/** What the parts of the evaluation routes share: the database and the route options, built once. */
interface EvaluationContext {
  sql: Sql;
  authed: { preHandler: [FastifyInstance["authenticate"]] };
}

/** Course and session evaluations: answering them, their forms, campaigns and results; never cached. */
export async function evaluationRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("Cache-Control", "no-store");
    return payload;
  });
  const authed: EvaluationContext["authed"] = { preHandler: [app.authenticate] };
  const ctx: EvaluationContext = { sql, authed };
  registerAnswering(app, ctx);
  registerForms(app, ctx);
  registerCampaigns(app, ctx);
  registerResults(app, ctx);
}

/** The person's open evaluations, and submitting one. */
function registerAnswering(app: FastifyInstance, { sql, authed }: EvaluationContext) {
  app.get("/v1/evaluations/mine", authed, async (req): Promise<{ invitations: EvaluationInvitation[] }> =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const user = await actor(tx, req.user, await sessionScope(req));
      await reconcileMine(tx, user);
      const rows = await tx<CampaignRow[]>`${projection(tx)} join evaluation_invitations i on i.campaign_id = e.id
        where i.user_id = ${user.sub} and not i.submitted and e.closed_at is null
        order by e.opened_at, e.id limit 200`;
      const invitations = await tx<{ id: string; campaignId: string }[]>`select id, campaign_id
        from evaluation_invitations where user_id = ${user.sub} and not submitted`;
      return {
        invitations: rows.map((r) => ({
          id: invitations.find((i) => i.campaignId === r.id)!.id,
          campaign: view(r),
          questions: r.questions,
        })),
      };
    }),
  );

  app.post("/v1/evaluations/invitations/:id/submit", authed, async (req) => {
    const { id } = Id.parse(req.params);
    const body = parseBody(SubmitEvaluation, req.body);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const user = await actor(tx, req.user, await sessionScope(req));
      const [invitation] = await tx<{ campaignId: string }[]>`select campaign_id from evaluation_invitations
        where id = ${id} and user_id = ${user.sub}`;
      if (!invitation) throw notFound("invitation");
      // Same lock order for submission and closure: campaign, then invitation.
      const [round] = await tx<{ closedAt: Date | null; questions: EvaluationQuestion[] }[]>`
        select e.closed_at, v.questions from evaluation_campaigns e join evaluation_form_versions v on v.id = e.form_version_id
        where e.id = ${invitation.campaignId} for share of e`;
      const [current] = await tx<{ submitted: boolean }[]>`select submitted from evaluation_invitations
        where id = ${id} and user_id = ${user.sub} for update`;
      if (!round || !current) throw notFound("invitation");
      if (current.submitted) return { ok: true }; // A lost response can be retried, including after closure.
      if (round.closedAt) throw new HttpError(409, "evaluation_closed", "the evaluation round is closed");
      const keys = new Set(round.questions.map((q) => q.id));
      if (
        Object.keys(body.answers).some((key) => !keys.has(key)) ||
        round.questions.some((q) =>
          q.kind === "scale" ? typeof body.answers[q.id] !== "number" : typeof body.answers[q.id] !== "string",
        )
      ) {
        throw new HttpError(400, "evaluation_answers", "answer each question using the requested type");
      }
      await tx`insert into evaluation_responses(tenant_id, campaign_id, answers)
        values (${user.tid}, ${invitation.campaignId}, ${tx.json(body.answers as postgres.JSONValue)})`;
      await tx`update evaluation_invitations set submitted = true where id = ${id}`;
      // No response ID, timestamp, event or audit link back to the person.
      return { ok: true };
    });
  });
}

/** What an evaluation can be about, and the forms: a new one and a new version of one. */
function registerForms(app: FastifyInstance, { sql, authed }: EvaluationContext) {
  app.get("/v1/evaluations/options", authed, async (req): Promise<EvaluationOptions> =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const user = await actor(tx, req.user, await sessionScope(req), true);
      const forms = await tx<EvaluationOptions["forms"]>`select distinct on (f.id)
        f.id, v.id as version_id, v.version, v.title, v.questions,
        (${can(user, "manageOrg")} or f.created_by = ${user.sub}) as can_edit
        from evaluation_forms f join evaluation_form_versions v on v.form_id = f.id
        order by f.id, v.version desc limit 500`;
      const courses = await tx<EvaluationOptions["courses"]>`select id, title from courses
        where status = 'published' and kind = 'course' and (${can(user, "manageOrg")} or created_by = ${user.sub})
        order by title, id limit 500`;
      const sessions = await tx<EvaluationOptions["sessions"]>`select id, title from live_sessions
        where (${can(user, "manageOrg")} or host_id = ${user.sub}) order by scheduled_start desc, id limit 500`;
      return { forms, courses, sessions };
    }),
  );

  app.post("/v1/evaluations/forms", authed, async (req, reply) => {
    const body = parseBody(EvaluationFormInput, req.body);
    const result = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const user = await actor(tx, req.user, await sessionScope(req), true);
      const [form] = await tx<{ id: string }[]>`insert into evaluation_forms(tenant_id, created_by)
        values (${user.tid}, ${user.sub}) returning id`;
      const [version] = await tx<
        { id: string }[]
      >`insert into evaluation_form_versions(tenant_id, form_id, version, title, questions)
        values (${user.tid}, ${form!.id}, 1, ${body.title}, ${tx.json(body.questions)}) returning id`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "evaluation.form_created",
        target: `evaluation-form:${form!.id}`,
      });
      return { id: form!.id, versionId: version!.id, version: 1 };
    });
    return reply.code(201).send(result);
  });

  app.post("/v1/evaluations/forms/:id/versions", authed, async (req, reply) => {
    const { id } = Id.parse(req.params);
    const body = parseBody(ReviseEvaluationForm, req.body);
    const result = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const user = await actor(tx, req.user, await sessionScope(req), true);
      await tx`select pg_advisory_xact_lock(hashtextextended(${id}, 846))`;
      const [form] = await tx<{ createdBy: string | null }[]>`select created_by from evaluation_forms where id = ${id}`;
      if (!form || (!can(user, "manageOrg") && form.createdBy !== user.sub)) throw notFound("form");
      const [latest] = await tx<
        { version: number }[]
      >`select max(version)::int as version from evaluation_form_versions where form_id = ${id}`;
      if (latest!.version !== body.expectedVersion)
        throw new HttpError(409, "evaluation_changed", "reload the questionnaire");
      const version = latest!.version + 1;
      const [row] = await tx<
        { id: string }[]
      >`insert into evaluation_form_versions(tenant_id, form_id, version, title, questions)
        values (${user.tid}, ${id}, ${version}, ${body.form.title}, ${tx.json(body.form.questions)}) returning id`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "evaluation.form_revised",
        target: `evaluation-form:${id}`,
        details: { version },
      });
      return { id, versionId: row!.id, version };
    });
    return reply.code(201).send(result);
  });
}

/** Campaigns: the list, a new one, and closing one. */
function registerCampaigns(app: FastifyInstance, { sql, authed }: EvaluationContext) {
  app.get("/v1/evaluations/campaigns", authed, async (req) =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const user = await actor(tx, req.user, await sessionScope(req), true);
      const rows = await tx<
        CampaignRow[]
      >`${projection(tx)} where ${owned(tx, user)} order by e.opened_at desc, e.id limit 500`;
      return { campaigns: rows.map(view) };
    }),
  );

  app.post("/v1/evaluations/campaigns", authed, async (req, reply) => {
    const body = parseBody(EvaluationCampaignInput, req.body);
    const result = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const user = await actor(tx, req.user, await sessionScope(req), true);
      const [version] = await tx`select id from evaluation_form_versions where id = ${body.formVersionId}`;
      if (!version) throw notFound("form version");
      const [target] = body.courseId
        ? await tx`select id from courses where id = ${body.courseId} and status = 'published' and kind = 'course'
            and (${can(user, "manageOrg")} or created_by = ${user.sub})`
        : await tx`select id from live_sessions where id = ${body.sessionId!} and (${can(user, "manageOrg")} or host_id = ${user.sub})`;
      if (!target) throw notFound("evaluation target");
      const [row] = await tx<
        { id: string }[]
      >`insert into evaluation_campaigns(tenant_id, form_version_id, course_id, session_id, min_responses)
        values (${user.tid}, ${body.formVersionId}, ${body.courseId}, ${body.sessionId}, ${body.minResponses}) returning id`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "evaluation.opened",
        target: `evaluation:${row!.id}`,
      });
      return { campaign: view(await campaign(tx, user, row!.id)) };
    });
    return reply.code(201).send(result);
  });

  app.post("/v1/evaluations/campaigns/:id/close", authed, async (req) => {
    const { id } = Id.parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const user = await actor(tx, req.user, await sessionScope(req), true);
      await campaign(tx, user, id);
      const changed =
        await tx`update evaluation_campaigns set closed_at = now() where id = ${id} and closed_at is null returning id`;
      if (changed.length)
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "evaluation.closed",
          target: `evaluation:${id}`,
        });
      return { campaign: view(await campaign(tx, user, id)) };
    });
  });
}

/** A campaign's results. */
function registerResults(app: FastifyInstance, { sql, authed }: EvaluationContext) {
  app.get("/v1/evaluations/campaigns/:id/results", authed, async (req): Promise<EvaluationResult> => {
    const { id } = Id.parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const user = await actor(tx, req.user, await sessionScope(req), true);
      const row = await campaign(tx, user, id);
      const base = { campaign: view(row), responseCount: null, questions: [] };
      if (!row.closedAt) return { ...base, state: "open" };
      const [total] = await tx<
        { n: number }[]
      >`select count(*)::int as n from evaluation_responses where campaign_id = ${id}`;
      if (total!.n < row.minResponses) return { ...base, state: "insufficient" };
      const questions: EvaluationResult["questions"] = [];
      for (const q of row.questions) {
        if (q.kind === "scale") {
          const [stat] = await tx<{ n: number; average: number }[]>`select count(*)::int as n,
            avg((answers ->> ${q.id})::numeric)::float as average from evaluation_responses where campaign_id = ${id}`;
          questions.push({
            ...q,
            count: stat!.n,
            average: Math.round(stat!.average * 100) / 100,
            texts: [],
            truncated: false,
          });
        } else {
          const [count] = await tx<{ n: number }[]>`select count(*)::int as n from evaluation_responses
            where campaign_id = ${id} and length(trim(answers ->> ${q.id})) > 0`;
          const enough = count!.n >= row.minResponses;
          const texts = enough
            ? await tx<{ text: string }[]>`select answers ->> ${q.id} as text from evaluation_responses
            where campaign_id = ${id} and length(trim(answers ->> ${q.id})) > 0 order by answers ->> ${q.id} limit 200`
            : [];
          questions.push({
            ...q,
            count: enough ? count!.n : null,
            average: null,
            texts: texts.map((t) => t.text),
            truncated: enough && count!.n > 200,
          });
        }
      }
      return { campaign: view(row), state: "ready", responseCount: total!.n, questions };
    });
  });
}
