/**
 * The integration API's course runs: an automation orders a course from the factory for a trainer, reads, cancels and
 * publishes it.
 */
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import {
  IntegrationCourseRun,
  IntegrationCourseRunRequest,
  IntegrationPage,
  StartCourseRequest,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import type { PlatformKms } from "../../crypto/kms.js";
import { audit } from "../../compliance/audit.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { orgCourseSettings } from "../../commons/org-courses.js";
import { cancelKitJob } from "../../kits/factory.js";
import { startKitOrder } from "../../kits/order.js";
import {
  integrationActor,
  withIntegrationTenant as withTenant,
  actorAudit,
  type AuthDeps,
  type IntegrationActor,
} from "./auth.js";
import { documented } from "./openapi.js";
import { asTrainer, findTrainer, type Trainer } from "./trainer.js";

const secured = (scope: string) => [{ machine: [scope] }, { session: [] }, { personalToken: [] }];
const Id = z.object({ id: z.uuid() });
const iso = (d: Date | null) => d?.toISOString() ?? null;
const num = (v: string | null) => (v === null ? null : Number(v));

/**
 * A run is the course factory's team order (ADR 0252), read outside row-level security by the
 * organisation's id: its title, trainer, step, what its jobs spent, and its course.
 */
async function runView(sql: Sql, tenantId: string, id: string) {
  const [r] = await sql<
    {
      id: string;
      order: { title: string; language: string; trainer?: string; jobs: string[] };
      status: z.infer<typeof IntegrationCourseRun>["status"];
      stage: string | null;
      costCapEur: string;
      courseId: string | null;
      courseStatus: string | null;
      error: string | null;
      createdAt: Date;
      finishedAt: Date | null;
    }[]
  >`
    select j.id, j.state->'order' as order, j.status, j.stage, j.cost_cap_eur, j.course_id, c.status as course_status, j.error, j.created_at, j.finished_at
    from kit_jobs j join kit_topics t on t.id = j.topic_id left join courses c on c.id = j.course_id
    where j.id = ${id} and j.kind = 'order' and t.tenant_id = ${tenantId} and j.state->'order' ? 'trainer'`;
  if (!r) throw notFound("course run");
  const jobs = r.order.jobs ?? [];
  const [spent] = jobs.length
    ? await sql<
        { eur: string }[]
      >`select coalesce(sum(cost_eur), 0) as eur from kit_jobs where id = any(${jobs}::uuid[])`
    : [{ eur: "0" }];
  return IntegrationCourseRun.parse({
    id: r.id,
    title: r.order.title,
    language: r.order.language,
    trainerId: r.order.trainer ?? null,
    status: r.status,
    stage: r.stage,
    waitReason: null,
    costEur: Number(spent!.eur),
    costCapEur: num(r.costCapEur),
    hardCapEur: null,
    courseId: r.courseId,
    courseStatus: r.courseStatus,
    error: r.error,
    createdAt: r.createdAt.toISOString(),
    startedAt: r.createdAt.toISOString(),
    finishedAt: iso(r.finishedAt),
  });
}

/**
 * Courses on request for an automation. A run is the course factory's order for teams (ADR 0252),
 * made for a trainer of the organisation: its topic, its missing blocks, then a draft course. The
 * budget never goes above the organisation's caps per course; an order that would need more ends.
 * Its course is published as the trainer, with their current roles.
 */
export async function integrationCourseRunRoutes(app: FastifyInstance, deps: RunDeps) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("cache-control", "no-store");
    return payload;
  });

  /** The run's trainer, still able to act on it. */
  const ownerOf = async (actor: IntegrationActor, id: string) =>
    withTenant(deps.sql, actor, async (tx) => {
      const run = await runView(deps.sql, actor.tenantId, id);
      if (!run.trainerId)
        throw new HttpError(409, "trainer_gone", "the run's trainer is no longer in the organisation");
      return { run, owner: await findTrainer(tx, { id: run.trainerId }) };
    });

  const audited = (actor: IntegrationActor, action: string, runId: string, details: Record<string, unknown> = {}) =>
    withTenant(deps.sql, actor, (tx) =>
      audit(tx, {
        ...actorAudit(actor),
        action,
        target: `course-run:${runId}`,
        details: { ...actorAudit(actor).details, ...details },
      }),
    );

  const ctx: RunCtx = { deps, ownerOf, audited };
  registerRunRequests(app, ctx);
  registerRunActions(app, ctx);
}

/** What the course-run routes share, built once per registration: the run's owner and its audit entry. */
interface RunCtx {
  deps: RunDeps;
  ownerOf: (
    actor: IntegrationActor,
    id: string,
  ) => Promise<{ run: Awaited<ReturnType<typeof runView>>; owner: Trainer }>;
  audited: (
    actor: IntegrationActor,
    action: string,
    runId: string,
    details?: Record<string, unknown>,
  ) => Promise<unknown>;
}

type RunDeps = AuthDeps & { kms: PlatformKms };

/** Asking for a run, and reading the organisation's runs. */
function registerRunRequests(app: FastifyInstance, ctx: RunCtx) {
  const { deps, audited } = ctx;
  app.post(
    "/v1/integration-api/course-runs",
    documented("Have the course factory write a course for a trainer, within the organisation's budget", {
      body: IntegrationCourseRunRequest,
      response: IntegrationCourseRun,
      status: 201,
      security: secured("course-runs:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "course-runs:write");
      if (!actor) return;
      const { trainerId, trainerEmail, costCap, hardCap, ...brief } = parseBody(IntegrationCourseRunRequest, req.body);
      const { t, caps } = await withTenant(deps.sql, actor, async (tx) => {
        const t = await findTrainer(tx, { id: trainerId, email: trainerEmail });
        const settings = await orgCourseSettings(tx, actor.tenantId);
        const cost = costCap ?? settings.costCap,
          hard = hardCap ?? settings.hardCap;
        // The organisation's caps per course are the most an automation may spend without an administrator.
        if (cost > settings.costCap || hard > settings.hardCap) {
          throw new HttpError(
            409,
            "above_budget",
            `the organisation's caps per course are ${settings.costCap} € and ${settings.hardCap} €`,
          );
        }
        return { t, caps: { costCap: cost, ...(hard > cost ? { hardCap: hard } : {}) } };
      });
      const runId = await startKitOrder(deps.sql, deps.kms, {
        request: StartCourseRequest.parse({
          title: brief.title,
          language: brief.language,
          level: brief.level,
          size: brief.size,
          approveObjectives: false,
          ...caps,
        }),
        owner: { tenantId: actor.tenantId, trainerId: t.id },
      });
      await audited(actor, "course_run.requested", runId, { trainerId: t.id, ...caps });
      return reply.code(201).send(await withTenant(deps.sql, actor, () => runView(deps.sql, actor.tenantId, runId)));
    },
  );

  app.get(
    "/v1/integration-api/course-runs",
    documented("Read the organisation's course runs (course studio)", {
      query: IntegrationPage,
      response: z.object({ items: z.array(IntegrationCourseRun), next: z.uuid().nullable() }),
      security: secured("course-runs:read"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "course-runs:read");
      if (!actor) return;
      const q = IntegrationPage.parse(req.query);
      return withTenant(deps.sql, actor, async () => {
        const ids = await deps.sql<{ id: string }[]>`
        select j.id from kit_jobs j join kit_topics t on t.id = j.topic_id
        where j.kind = 'order' and t.tenant_id = ${actor.tenantId} and j.state->'order' ? 'trainer'
          and (${q.after ?? null}::uuid is null or j.id > ${q.after ?? null}::uuid) order by j.id limit ${q.limit + 1}`;
        const items = await Promise.all(ids.slice(0, q.limit).map((r) => runView(deps.sql, actor.tenantId, r.id)));
        return { items, next: ids.length > q.limit ? ids[q.limit - 1]!.id : null };
      });
    },
  );

  app.get(
    "/v1/integration-api/course-runs/:id",
    documented("Read a course run: its status, what it waits for, its course", {
      response: IntegrationCourseRun,
      security: secured("course-runs:read"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "course-runs:read");
      if (!actor) return;
      const { id } = Id.parse(req.params);
      return withTenant(deps.sql, actor, () => runView(deps.sql, actor.tenantId, id));
    },
  );
}

/** Cancelling a run that has not finished, and publishing the course a finished one wrote. */
function registerRunActions(app: FastifyInstance, ctx: RunCtx) {
  const { deps, ownerOf, audited } = ctx;
  app.post(
    "/v1/integration-api/course-runs/:id/cancel",
    documented("Cancel a course run that has not finished", {
      response: IntegrationCourseRun,
      security: secured("course-runs:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "course-runs:write");
      if (!actor) return;
      const { id } = Id.parse(req.params);
      const { run } = await ownerOf(actor, id);
      if (!["queued", "running", "waiting"].includes(run.status))
        throw new HttpError(409, "run_finished", "the run has finished already");
      await cancelKitJob(deps.sql, id);
      await audited(actor, "course_run.cancelled", id);
      return withTenant(deps.sql, actor, () => runView(deps.sql, actor.tenantId, id));
    },
  );

  app.post(
    "/v1/integration-api/course-runs/:id/publish",
    documented("Publish the course a finished run wrote, so it can be assigned", {
      response: IntegrationCourseRun,
      security: secured("course-runs:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "course-runs:write");
      if (!actor) return;
      const { id } = Id.parse(req.params);
      const { run, owner } = await ownerOf(actor, id);
      if (run.status !== "done" || !run.courseId)
        throw new HttpError(409, "run_not_done", "the run has not written its course yet");
      if (run.courseStatus !== "published") {
        await asTrainer(app, deps.config.cell.id, owner, {
          method: "POST",
          url: `/v1/courses/${run.courseId}/publish`,
          payload: {},
        });
        await audited(actor, "course_run.published", id, { courseId: run.courseId });
      }
      return withTenant(deps.sql, actor, () => runView(deps.sql, actor.tenantId, id));
    },
  );
}
