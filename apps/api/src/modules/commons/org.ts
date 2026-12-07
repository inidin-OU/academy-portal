/** Courses on request in an organisation: its course factory, knowledge providers, team orders, media and downloads. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Keyring } from "../../crypto/keyring.js";
import { z } from "zod";
import {
  CourseDownloadsRequest,
  CourseVideosRequest,
  type CourseMediaResult,
  OrgCourseSettings,
  StartCourseRequest,
  TeamCourseRequest,
  type MyKitOrderView,
  SaveKnowledgeProviderRequest,
  TestKnowledgeProviderRequest,
  type KnowledgeProviderTest,
  type KnowledgeProviderView,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import type { AiRouter } from "../../ai/resolver.js";
import type { PlatformKms } from "../../crypto/kms.js";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { orgCourseSettings } from "../../commons/org-courses.js";
import { startKitOrder } from "../../kits/order.js";
import { cancelKitJob } from "../../kits/factory.js";
import { courseVideos, illustrateCourse, narrateCourse } from "../../commons/media.js";
import type { ContentCredentialsConfig } from "../../media/provenance.js";
import { providerFailure } from "../../integrations/http.js";
import type { ObjectStore } from "../../storage/store.js";
import type { CommonsStore } from "../../commons/store.js";
import type { KnowledgeProviders } from "../../commons/providers.js";
import { audit } from "../../compliance/audit.js";
import { withTenant } from "../../db/client.js";
import { kitRoutes } from "../kits/routes.js";
import { agentStarts } from "../kits/agent-starts.js";
import { agentEdits } from "../kits/agent-edits.js";
import { keptBlockEstimate } from "../../kits/estimate.js";
import { platformKitPicker } from "../../kits/models.js";

const IdParams = z.object({ id: z.uuid() });

/** The course factory's log entries; a step an agent took on the person's word says so, with its client (ADR 0530). */
const kitAudit =
  (sql: Sql) => (req: FastifyRequest, action: string, target: string, details: Record<string, unknown>) =>
    withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action,
        details: {
          target,
          ...details,
          ...(req.user.via === "access_token" ? { via: "agent", ...(req.user.oc ? { client: req.user.oc } : {}) } : {}),
        },
      }),
    );

/** The services the organisation's course routes use. */
interface OrgCourseDeps {
  sql: Sql;
  store: CommonsStore;
  router: AiRouter;
  kms: PlatformKms;
  keyring: Keyring;
  files: ObjectStore;
  wikimediaUrl: string;
  providers: KnowledgeProviders;
  config: ContentCredentialsConfig;
}

/** What the organisation's course route groups share, built once per registration. */
function orgCourseContext(app: FastifyInstance, deps: OrgCourseDeps) {
  const { sql } = deps;
  const admin = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const teach = { preHandler: [app.authenticate, requirePermission("teach")] };

  return { deps, admin, teach, sql };
}

type OrgCourseContext = ReturnType<typeof orgCourseContext>;

/** The course factory for the organisation's own topics (ADR 0245), with agent runs and edits. */
async function registerOrgFactoryRoutes(app: FastifyInstance, shared: OrgCourseContext): Promise<void> {
  const { deps, teach, sql } = shared;
  // ── The course factory for the organisation's own topics (ADR 0245): its trainers, its AI, its log ──

  // On the organisation's own AI and its own history with the platform's (ADR 0418).
  const estimate = (owner: string) => keptBlockEstimate(sql, platformKitPicker(deps.router), owner, deps.router.effort);
  // Runs an agent starts: only with the estimate shown and the cap the person confirmed (ADR 0530 part 2).
  agentStarts(app, { sql, prefix: "/v1/admin/kits", owner: (req) => req.user.tid, estimate });
  // An agent builds the kit: on the revision it read, naming its authorship, within a daily limit (ADR 0530 part 3).
  agentEdits(app, { sql, prefix: "/v1/admin/kits", owner: (req) => req.user.tid });
  await kitRoutes(
    app,
    { sql, pictures: { keyring: deps.keyring, store: deps.files }, estimate },
    {
      read: teach,
      write: teach,
      review: teach,
      actor: (req) => Promise.resolve(req.user.acc ?? null),
      record: kitAudit(sql),
    },
    {
      prefix: "/v1/admin/kits",
      owner: (req) => req.user.tid,
      courseOwner: (req) => Promise.resolve({ tenantId: req.user.tid, authorId: req.user.sub }),
    },
  );
}

/** The organisation's knowledge providers (ADR 0232), and its settings and budget for courses on request. */
function registerProviderAndSettingsRoutes(app: FastifyInstance, shared: OrgCourseContext): void {
  const { deps, admin, teach, sql } = shared;
  // ── The organisation's knowledge providers by API (ADR 0232) ──

  app.get("/v1/admin/knowledge-providers", admin, async (req): Promise<{ providers: KnowledgeProviderView[] }> => ({
    providers: await deps.providers.list(req.user.tid),
  }));

  app.post("/v1/admin/knowledge-providers", admin, async (req, reply) => {
    const body = parseBody(SaveKnowledgeProviderRequest, req.body);
    const provider = await deps.providers.save(req.user.tid, null, body, req.user.sub);
    await ((action: string, id: string, details: Record<string, unknown>) =>
      withTenant(sql, { tenantId: req.user.tid }, (tx) =>
        audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action, details: { id, ...details } }),
      ))("knowledge_provider.created", provider.id, {
      name: provider.name,
      endpoint: provider.endpoint,
      enabled: provider.enabled,
    });
    return reply.code(201).send({ provider });
  });

  app.put("/v1/admin/knowledge-providers/:id", admin, async (req): Promise<{ provider: KnowledgeProviderView }> => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = parseBody(SaveKnowledgeProviderRequest, req.body);
    const provider = await deps.providers.save(req.user.tid, id, body, req.user.sub);
    await ((action: string, id: string, details: Record<string, unknown>) =>
      withTenant(sql, { tenantId: req.user.tid }, (tx) =>
        audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action, details: { id, ...details } }),
      ))("knowledge_provider.changed", id, {
      name: provider.name,
      endpoint: provider.endpoint,
      enabled: provider.enabled,
      key: body.secret === undefined ? "kept" : body.secret ? "set" : "removed",
    });
    return { provider };
  });

  app.delete("/v1/admin/knowledge-providers/:id", admin, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    await deps.providers.remove(req.user.tid, id);
    await ((action: string, id: string, details: Record<string, unknown>) =>
      withTenant(sql, { tenantId: req.user.tid }, (tx) =>
        audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action, details: { id, ...details } }),
      ))("knowledge_provider.deleted", id, {});
    return reply.code(204).send();
  });

  /** A test search: what comes back, or why nothing does; nothing of it is kept. */
  app.post("/v1/admin/knowledge-providers/:id/test", admin, async (req): Promise<{ test: KnowledgeProviderTest }> => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { query } = parseBody(TestKnowledgeProviderRequest, req.body);
    return { test: await deps.providers.test(req.user.tid, id, query) };
  });

  // ── Settings and budget (administrators) ──

  app.get("/v1/admin/course-requests", teach, async (req): Promise<{ settings: OrgCourseSettings }> => ({
    settings: await orgCourseSettings(sql, req.user.tid),
  }));

  app.put("/v1/admin/course-requests", admin, async (req): Promise<{ settings: OrgCourseSettings }> => {
    const body = parseBody(OrgCourseSettings, req.body);
    if (body.hardCap < body.costCap)
      throw new HttpError(400, "hard_cap_too_low", "the hard cap can't be below the cost cap");
    await sql`
      insert into org_course_settings (tenant_id, requests, cost_cap_eur, hard_cap_eur, downloads, per_person_month, updated_by)
      values (${req.user.tid}, ${body.requests}, ${body.costCap}, ${body.hardCap}, ${body.downloads}, ${body.perPersonMonth}, ${req.user.sub})
      on conflict (tenant_id) do update set requests = excluded.requests, cost_cap_eur = excluded.cost_cap_eur, hard_cap_eur = excluded.hard_cap_eur,
        downloads = excluded.downloads, per_person_month = excluded.per_person_month, updated_by = excluded.updated_by, updated_at = now()
    `;
    return { settings: await orgCourseSettings(sql, req.user.tid) };
  });
}

/** Courses on request for teams (ADR 0252): the factory's order jobs, as drafts of the catalogue. */
function registerTeamOrderRoutes(app: FastifyInstance, shared: OrgCourseContext): void {
  const { deps, teach, sql } = shared;
  // ── Courses on request for teams (trainers): the course factory's order jobs, as drafts of the catalogue (ADR 0252) ──

  const teamOrders = async (tenantId: string, id?: string): Promise<MyKitOrderView[]> => {
    const rows = await sql<
      {
        id: string;
        title: string | null;
        status: MyKitOrderView["status"];
        stage: string | null;
        courseId: string | null;
        error: string | null;
        createdAt: Date;
      }[]
    >`
      select j.id, j.state->'order'->>'title' as title, j.status, j.stage, j.course_id, j.error, j.created_at
      from kit_jobs j join kit_topics t on t.id = j.topic_id
      where j.kind = 'order' and t.tenant_id = ${tenantId} and j.state->'order' ? 'trainer' and ${id ? sql`j.id = ${id}` : sql`true`}
      order by j.created_at desc limit 50
    `;
    return rows.map((r) => ({
      id: r.id,
      title: r.title ?? "",
      status: r.status,
      step: r.stage === "design" || r.stage === "compose" ? r.stage : r.stage === "writing" ? "blocks" : null,
      courseId: r.courseId,
      error: r.status === "failed" ? r.error : null,
      createdAt: r.createdAt.toISOString(),
    }));
  };

  app.get("/v1/admin/kit-orders", teach, async (req): Promise<{ orders: MyKitOrderView[] }> => ({
    orders: await teamOrders(req.user.tid),
  }));

  /** A trainer has the course factory make a course for teams, within the organisation's caps per course. */
  app.post("/v1/admin/kit-orders", teach, async (req, reply) => {
    const body = parseBody(TeamCourseRequest, req.body);
    const settings = await orgCourseSettings(sql, req.user.tid);
    const costCap = body.costCap ?? settings.costCap;
    const hardCap = body.hardCap ?? settings.hardCap;
    if (costCap > settings.costCap || hardCap > settings.hardCap) {
      throw new HttpError(
        409,
        "above_budget",
        `the organisation's caps per course are ${settings.costCap} € and ${settings.hardCap} €`,
      );
    }
    const request = StartCourseRequest.parse({
      ...body,
      approveObjectives: false,
      costCap,
      ...(hardCap > costCap ? { hardCap } : {}),
    });
    const id = await startKitOrder(sql, deps.kms, {
      request,
      owner: { tenantId: req.user.tid, trainerId: req.user.sub },
    });
    await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "kit.team_order_started",
        details: { id, title: body.title },
      }),
    );
    return reply.code(201).send({ order: (await teamOrders(req.user.tid, id))[0] });
  });

  app.post("/v1/admin/kit-orders/:id/cancel", teach, async (req): Promise<{ order: MyKitOrderView }> => {
    const { id } = IdParams.parse(req.params);
    const [order] = await teamOrders(req.user.tid, id);
    if (!order) throw notFound("course order");
    if (!["queued", "running", "waiting"].includes(order.status))
      throw new HttpError(409, "run_finished", "the order has ended already");
    await cancelKitJob(sql, id);
    return { order: (await teamOrders(req.user.tid, id))[0]! };
  });
}

/** Media (ADR 0164) and downloads for a course of the organisation. */
function registerCourseMediaRoutes(app: FastifyInstance, shared: OrgCourseContext): void {
  const { deps, teach, sql } = shared;
  // ── Media for a course (trainers, ADR 0164): on a button, on the organisation's AI ──

  /** A course of the organisation the trainer may work on (not a person's own), with its language. */
  const mediaCourse = async (tenantId: string, userId: string, id: string): Promise<{ language: string }> => {
    const [c] = await sql<{ language: string }[]>`
      select coalesce(
        (select t.language from kit_jobs j join kit_topics t on t.id = j.topic_id where j.course_id = c.id limit 1),
        'de') as language
      from courses c where c.id = ${id} and c.tenant_id = ${tenantId} and (c.owner_user_id is null or c.owner_user_id = ${userId})
    `;
    if (!c) throw notFound("course");
    return c;
  };

  app.post("/v1/admin/courses/:id/narrate", teach, async (req): Promise<CourseMediaResult> => {
    const { id } = IdParams.parse(req.params);
    const { language } = await mediaCourse(req.user.tid, req.user.sub, id);
    try {
      const r = await narrateCourse(
        { sql, router: deps.router, store: deps.files, config: deps.config },
        { scope: req.user.tid, tenantId: req.user.tid, courseId: id, userId: req.user.sub, language },
      );
      return { done: r.narrated, remaining: r.remaining };
    } catch (err) {
      throw err instanceof HttpError ? err : providerFailure(err);
    }
  });

  app.post("/v1/admin/courses/:id/illustrate", teach, async (req): Promise<CourseMediaResult> => {
    const { id } = IdParams.parse(req.params);
    await mediaCourse(req.user.tid, req.user.sub, id);
    const r = await illustrateCourse(
      { sql, store: deps.files, commonsUrl: deps.wikimediaUrl },
      { tenantId: req.user.tid, courseId: id },
    );
    return { done: r.added, remaining: r.remaining };
  });

  app.post("/v1/admin/courses/:id/videos", teach, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { language } = await mediaCourse(req.user.tid, req.user.sub, id);
    const body = parseBody(CourseVideosRequest, req.body);
    return courseVideos(sql, { tenantId: req.user.tid, userId: req.user.sub, courseId: id, language, ...body });
  });

  // ── Downloads per course (trainers) ──

  app.get(
    "/v1/admin/courses/:id/downloads",
    teach,
    async (req): Promise<{ downloads: boolean | null; organisation: boolean }> => {
      const { id } = IdParams.parse(req.params);
      const [row] = await sql<{ downloads: boolean | null }[]>`
      select downloads from courses where id = ${id} and tenant_id = ${req.user.tid} and (owner_user_id is null or owner_user_id = ${req.user.sub})
    `;
      if (!row) throw notFound("course");
      return { downloads: row.downloads, organisation: (await orgCourseSettings(sql, req.user.tid)).downloads };
    },
  );

  app.put("/v1/admin/courses/:id/downloads", teach, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CourseDownloadsRequest, req.body);
    const [hit] = await sql`
      update courses set downloads = ${body.downloads}, updated_at = now()
      where id = ${id} and tenant_id = ${req.user.tid} and (owner_user_id is null or owner_user_id = ${req.user.sub}) returning 1
    `;
    if (!hit) throw notFound("course");
    return { downloads: body.downloads };
  });
}

/**
 * Courses on request in an organisation (ADR 0161, 0252). Administrators set whether staff may order
 * them, one course's caps, a monthly limit per person and downloads. Trainers work in the
 * organisation's course factory (ADR 0245), have it make courses for teams as drafts, and allow
 * downloads per course. Everything here runs on the organisation's AI.
 */
export async function orgCourseRoutes(app: FastifyInstance, deps: OrgCourseDeps) {
  const shared = orgCourseContext(app, deps);
  await registerOrgFactoryRoutes(app, shared);
  registerProviderAndSettingsRoutes(app, shared);
  registerTeamOrderRoutes(app, shared);
  registerCourseMediaRoutes(app, shared);
}
