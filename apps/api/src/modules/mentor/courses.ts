/** The companion's learning path and placements (ADR 0144): the person's alone. */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  AddPathStepRequest,
  AnswerPlacementRequest,
  type Placement,
  type PlacementResult,
  type PathStep,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import type { AiGateway } from "../../ai/gateway.js";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import type { CommonsStore } from "../../commons/store.js";
import { admitPlatformAi, premiumActive } from "../../auth/premium.js";
import { asPerson, F_MEMORY } from "../../companion/memory.js";
import { saveWish, wishesOf } from "../../companion/plan.js";
import { addStep, answerPlacement, coursesElsewhere, createPlacement, pathOf } from "../../companion/courses.js";
import { registerPassages } from "../../kits/sources.js";
import { learnerAi, requireCompanion } from "./access.js";

/**
 * A placement runs only when the person starts it themselves in the portal, where its start screen
 * says what the result is for (ADR 0301): never through an access token, so no assistant or
 * automation starts or answers one for them.
 */
function requireOwnPlacement(user: Claims) {
  // The person's own learning app shows the same start page and purpose (ADR 0379).
  if (user.via && !user.app)
    throw new HttpError(403, "placement_in_portal", "a placement runs only when you start it yourself in the portal");
}

const IdParams = z.object({ id: z.uuid() });
/** The services the learning path and placement routes use. */
interface CompanionCourseDeps {
  sql: Sql;
  redis: Redis;
  gateway: AiGateway;
  personKeys: PersonKeyring;
  commons: CommonsStore;
}

/** What the learning path and placement route groups share, built once per registration. */
function companionCourseContext(
  app: FastifyInstance,
  { sql, redis, gateway, personKeys, commons }: CompanionCourseDeps,
) {
  const authed = { preHandler: [app.authenticateCompanion] };
  const companion = { preHandler: [app.authenticateCompanion, requireCompanion(sql, gateway.llm, gateway.platform)] };
  const person = (user: Claims) => ({ tenantId: user.tid, userId: user.sub });
  // A free learner's one path holds courses of every organisation they learn with (ADR 0352).
  const elsewhere = (user: Claims) => (user.acc ? (ids: string[]) => coursesElsewhere(sql, user.acc!, ids) : undefined);

  return { sql, redis, gateway, personKeys, commons, authed, companion, person, elsewhere };
}

type CompanionCourseContext = ReturnType<typeof companionCourseContext>;

/** The person's learning path: its steps, adding and removing courses, and carrying it into the planner. */
function registerPathRoutes(app: FastifyInstance, shared: CompanionCourseContext): void {
  const { sql, personKeys, authed, person, elsewhere } = shared;
  app.get("/v1/companion/path", authed, async (req): Promise<{ steps: PathStep[] }> => ({
    steps: await asPerson(sql, person(req.user), (tx) => pathOf(tx, personKeys, person(req.user), elsewhere(req.user))),
  }));

  app.post("/v1/companion/path", authed, async (req): Promise<{ steps: PathStep[] }> => {
    const body = parseBody(AddPathStepRequest, req.body);
    const user = req.user;
    // In an organisation's course, a free learner's course is checked there, as that membership (ADR 0352).
    const at = req.companionAt;
    const reachable = at
      ? await asPerson(sql, person(at), async (tx) => {
          const [c] = await tx<{ ok: boolean }[]>`
            select (course_access(c.id, ${at.sub}) or c.listed_publicly) as ok from courses c where c.id = ${body.courseId} and c.status = 'published'`;
          // Not the organisation's: maybe the learner's own (the personal academy's), checked below.
          return c ? c.ok : undefined;
        })
      : undefined;
    return asPerson(sql, person(user), async (tx) => {
      if (!(await addStep(tx, personKeys, person(user), body, reachable))) throw notFound("course");
      return { steps: await pathOf(tx, personKeys, person(user), elsewhere(user)) };
    });
  });

  app.delete("/v1/companion/path/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await asPerson(sql, person(user), async (tx) => {
      const res = await tx`delete from companion_path_steps where id = ${id} and user_id = ${user.sub}`;
      if (res.count === 0) throw notFound("step");
    });
    return { ok: true };
  });

  /** Pro (ADR 0100): the path's open courses become goals in the person's own planner. */
  app.post("/v1/companion/path/planner", authed, async (req) => {
    const user = req.user;
    if (!user.acc || !(await premiumActive(sql, user.acc)))
      throw new HttpError(403, "pro_required", "this comes with Pro");
    const steps = (
      await asPerson(sql, person(user), (tx) => pathOf(tx, personKeys, person(user), elsewhere(user)))
    ).filter((s) => !s.doneAt && s.progress < 1);
    const [have] = await sql<{ n: number }[]>`select count(*)::int as n from pro_goals where account_id = ${user.acc}`;
    let added = 0;
    for (const s of steps) {
      if (have!.n + added >= 200) break;
      const res = await sql`
        insert into pro_goals (account_id, title) select ${user.acc}, ${s.title.slice(0, 200)}
        where not exists (select 1 from pro_goals where account_id = ${user.acc} and title = ${s.title.slice(0, 200)} and done_at is null)
      `;
      added += res.count;
    }
    return { added };
  });
}

/** Placements for a wish: asking the questions and grading the answers. */
function registerPlacementRoutes(app: FastifyInstance, shared: CompanionCourseContext): void {
  const { sql, redis, gateway, personKeys, commons, authed, companion, person } = shared;
  /** A placement for one of the person's wishes, from pages of the source register read now; 409 when it has none on the wish. */
  app.post("/v1/companion/wishes/:id/placement", companion, async (req, reply): Promise<{ placement: Placement }> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    requireOwnPlacement(user);
    const ai = await learnerAi(sql, user);
    const provider = ai.platform
      ? await gateway.platformProvider("chat.companion")
      : await gateway.providerFor(user.tid, "chat.companion");
    await gateway.admit(user.tid, user.sub, "placement");
    if (ai.platform) await admitPlatformAi(sql, redis, user.acc!);
    const started = Date.now();
    const made = await asPerson(sql, person(user), async (tx) => {
      const wish = (await wishesOf(tx, personKeys, person(user))).find((w) => w.id === id);
      if (!wish) throw notFound("wish");
      return createPlacement(
        tx,
        personKeys,
        {
          find: (q) => registerPassages(sql, (url) => commons.readOnce(url, { language: null }), q, { limit: 6 }),
          provider,
        },
        { ...person(user), platformLearner: ai.platform },
        wish,
      );
    });
    if (!made) throw new HttpError(409, "no_material", "the knowledge base has nothing checked on this topic yet");
    await gateway.record({
      tenantId: user.tid,
      userId: user.sub,
      feature: "companion_placement",
      provider: ai.platform ? `platform:${provider.name}` : provider.name,
      ...made.result,
      latencyMs: Date.now() - started,
    });
    return reply.status(201).send({ placement: made.placement });
  });

  /** Grades a placement; its level goes to the wish, and a note to the memory unless it is paused. */
  app.post("/v1/companion/placements/:id/answers", authed, async (req): Promise<PlacementResult> => {
    const { id } = IdParams.parse(req.params);
    const { answers } = parseBody(AnswerPlacementRequest, req.body);
    const user = req.user;
    requireOwnPlacement(user);
    return asPerson(sql, person(user), async (tx) => {
      const graded = await answerPlacement(tx, personKeys, person(user), id, answers);
      if (!graded) throw notFound("placement");
      const { wishId, ...result } = graded;
      const wish = (await wishesOf(tx, personKeys, person(user))).find((w) => w.id === wishId);
      if (wish?.conversationId) {
        const right = result.results.filter((r) => r.correct).length;
        await saveWish(tx, personKeys, person(user), {
          conversationId: wish.conversationId,
          wish: {
            ...wish.wish,
            level: result.level,
            prior: [wish.wish.prior, `placement ${right}/${result.results.length}`]
              .filter(Boolean)
              .join("; ")
              .slice(0, 500),
          },
          status: wish.status,
        });
        const [paused] = await tx<
          { on: boolean }[]
        >`select memory_paused as on from companion_settings where user_id = ${user.sub}`;
        if (!paused?.on) {
          const note = `Placement on ${wish.wish.topic ?? "the topic"}: ${right} of ${result.results.length} right (${result.level}).`;
          await tx`
            insert into companion_memories (tenant_id, user_id, kind, text, source, conversation_id)
            values (${user.tid}, ${user.sub}, 'prior', ${await personKeys.encrypt(tx, user.sub, F_MEMORY, note)}, 'conversation', ${wish.conversationId})
          `;
        }
      }
      return result;
    });
  });
}

/**
 * The learning path and placements (ADR 0144), the person's alone (ADR 0138). The path takes
 * courses the person can reach; Pro accounts can carry it into their planner. A placement asks a
 * few questions from the platform's checked knowledge base and sets the wish's level.
 */
export async function companionCourseRoutes(app: FastifyInstance, deps: CompanionCourseDeps) {
  const shared = companionCourseContext(app, deps);
  registerPathRoutes(app, shared);
  registerPlacementRoutes(app, shared);
}
