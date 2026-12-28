/**
 * Lab environments of organisations (ADR 0198). Trainers compose them from the platform's base
 * images and building blocks, within what the organisation allows, for their classes' tasks;
 * administrators keep the organisation's templates and say which blocks and resource classes it
 * allows. The platform's templates are there for everyone to start from.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CreateEnvironmentRequest,
  LabFiles,
  NewEnvironmentVersionRequest,
  OrgEnvironmentSettings,
  ResolveEnvironmentRequest,
  UpdateEnvironmentRequest,
  labStarterFiles,
  type EnvCatalogView,
  type EnvironmentView,
  type EnvResolution,
  type EnvSpec,
  type LabProject,
  type LabProjectLanguage,
  type OrgEnvironmentsView,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { can, requirePermission, type Claims } from "../../auth/plugin.js";
import { accountIdOf } from "../../auth/accounts.js";
import { audit } from "../../compliance/audit.js";
import { loadCatalog } from "../../labs/environments/catalog-db.js";
import { orgImageRoutes } from "./org-images.js";
import { catalogView, resolveEnvironment } from "../../labs/environments/resolve.js";
import {
  addEnvironmentVersion,
  createEnvironment,
  environmentView,
  rebuildEnvironment,
  updateEnvironment,
} from "../../labs/environments/store.js";
import { loadProject, toProject, userActor } from "./projects.js";

const IdParams = z.object({ id: z.uuid() });
/** What a probe may bring: the starting files to test with (a task being written), else the language's own. */
const ProbeRequest = z.object({ files: LabFiles.optional() });

/** What the organisation allows of the building blocks and resource classes (none set: everything). */
export async function orgSettingsOf(sql: Sql, tenantId: string): Promise<OrgEnvironmentSettings> {
  const [row] = await sql<{ blocks: string[] | null; resources: OrgEnvironmentSettings["resources"] }[]>`
    select blocks, resources from lab_org_environment_settings where tenant_id = ${tenantId}
  `;
  return { blocks: row?.blocks ?? null, resources: row?.resources ?? null };
}

/** Refuses a choice outside what the organisation allows. */
export function checkAllowed(settings: OrgEnvironmentSettings, spec: EnvSpec): void {
  const blocked = settings.blocks ? spec.blocks.filter((b) => !settings.blocks!.includes(b)) : [];
  if (blocked.length)
    throw new HttpError(403, "lab_env_block_not_allowed", `your organisation doesn't allow: ${blocked.join(", ")}`);
  if (settings.resources && !settings.resources.includes(spec.resources))
    throw new HttpError(
      403,
      "lab_env_resources_not_allowed",
      `your organisation doesn't allow the resource class ${spec.resources}`,
    );
}

/** The organisations' lab environments, and their own lab images (ADR 0493 K5). */
export async function orgEnvironmentRoutes(app: FastifyInstance, opts: { sql: Sql }) {
  await environmentRoutes(app, opts);
  await orgImageRoutes(app, opts);
}

/** The route options: trainers, and the organisation's administrators. */
function environmentOptions(app: FastifyInstance) {
  const teaching = { preHandler: [app.authenticate, requirePermission("teach")] };
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  return { teaching, admins };
}

/** Reading and changing an environment as the organisation may, and recording what changed; built once. */
function environmentHelpers(sql: Sql) {
  /** An environment trainers of the organisation may read: their own, or the platform's. */
  const readable = async (tenantId: string, id: string): Promise<EnvironmentView> => {
    const env = await environmentView(sql, id);
    if (env.tenantId !== null && env.tenantId !== tenantId) throw notFound("environment");
    return env;
  };
  /** One the organisation may change: its own only. */
  const own = async (tenantId: string, id: string): Promise<EnvironmentView> => {
    const env = await readable(tenantId, id);
    if (env.tenantId !== tenantId)
      throw new HttpError(
        403,
        "lab_env_platform",
        "the platform's environments are changed by the platform; start your own from it",
      );
    return env;
  };
  const record = (claims: Claims, action: string, target: string, details: Record<string, unknown> = {}) =>
    withTenant(sql, { tenantId: claims.tid }, (tx) =>
      audit(tx, { tenantId: claims.tid, actorId: claims.sub, action, target, details }),
    );
  return { readable, own, record };
}

/** What the parts of the environment routes share: the database, the route options and the helpers, built once. */
type EnvironmentContext = { sql: Sql } & ReturnType<typeof environmentOptions> & ReturnType<typeof environmentHelpers>;

/** The organisation's environments and its settings for them. */
async function environmentRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const ctx: EnvironmentContext = { sql, ...environmentOptions(app), ...environmentHelpers(sql) };
  registerEnvironmentChoices(app, ctx);
  registerEnvironmentChanges(app, ctx);
}

/** The catalogue, resolving a choice, the organisation's environments, a new one, reading and changing one. */
function registerEnvironmentChoices(
  app: FastifyInstance,
  { sql, teaching, readable, own, record }: EnvironmentContext,
) {
  app.get(
    "/v1/lab-environments/catalog",
    teaching,
    async (req): Promise<{ catalog: EnvCatalogView; settings: OrgEnvironmentSettings }> => ({
      catalog: catalogView(await loadCatalog(sql)),
      settings: await orgSettingsOf(sql, req.user.tid),
    }),
  );

  app.post("/v1/lab-environments/resolve", teaching, async (req): Promise<{ resolution: EnvResolution }> => {
    const { spec } = parseBody(ResolveEnvironmentRequest, req.body);
    checkAllowed(await orgSettingsOf(sql, req.user.tid), spec);
    return { resolution: resolveEnvironment(spec, await loadCatalog(sql)) };
  });

  app.get("/v1/lab-environments/organisation", teaching, async (req): Promise<OrgEnvironmentsView> => {
    const tenantId = req.user.tid;
    const rows = await sql<{ id: string; tenantId: string | null; template: boolean }[]>`
      select id, tenant_id, template from lab_environments where tenant_id = ${tenantId} or (tenant_id is null and template) order by title
    `;
    const all = await Promise.all(rows.map((r) => environmentView(sql, r.id)));
    return {
      environments: all.filter((e) => e.tenantId === tenantId),
      templates: all.filter((e) => e.template),
      settings: await orgSettingsOf(sql, tenantId),
    };
  });

  app.post("/v1/lab-environments", teaching, async (req, reply) => {
    const body = parseBody(CreateEnvironmentRequest, req.body);
    // The organisation's templates are its administrators' to keep.
    if (body.template && !can(req.user, "manageOrg"))
      throw new HttpError(403, "forbidden", "only administrators keep the organisation's templates");
    checkAllowed(await orgSettingsOf(sql, req.user.tid), body.spec);
    const id = await createEnvironment(sql, { ...body, tenantId: req.user.tid }, await accountIdOf(sql, req.user));
    await record(req.user, "lab_environment.created", `lab_environment:${id}`, {
      key: body.key,
      template: body.template,
    });
    return reply.status(201).send({ environment: await environmentView(sql, id) });
  });

  app.get("/v1/lab-environments/:id", teaching, async (req) => ({
    environment: await readable(req.user.tid, IdParams.parse(req.params).id),
  }));

  app.patch("/v1/lab-environments/:id", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateEnvironmentRequest, req.body);
    const env = await own(req.user.tid, id);
    if ((body.template !== undefined || env.template) && !can(req.user, "manageOrg"))
      throw new HttpError(403, "forbidden", "only administrators keep the organisation's templates");
    await updateEnvironment(sql, id, body);
    await record(req.user, "lab_environment.updated", `lab_environment:${id}`, body);
    return { environment: await environmentView(sql, id) };
  });
}

/** New versions, builds, a trainer's test project, and the organisation's settings. */
function registerEnvironmentChanges(
  app: FastifyInstance,
  { sql, teaching, admins, readable, own, record }: EnvironmentContext,
) {
  /** A changed choice is a new version: tasks keep the version they pinned until a trainer moves them. */
  app.post("/v1/lab-environments/:id/versions", teaching, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { spec } = parseBody(NewEnvironmentVersionRequest, req.body);
    const env = await own(req.user.tid, id);
    if (env.template && !can(req.user, "manageOrg"))
      throw new HttpError(403, "forbidden", "only administrators keep the organisation's templates");
    checkAllowed(await orgSettingsOf(sql, req.user.tid), spec);
    const { version, created } = await addEnvironmentVersion(sql, id, spec);
    if (created) await record(req.user, "lab_environment.version_added", `lab_environment:${id}`, { version });
    return reply.status(created ? 201 : 200).send({ environment: await environmentView(sql, id), created });
  });

  app.post("/v1/lab-environments/:id/build", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    await own(req.user.tid, id);
    await rebuildEnvironment(sql, id, false);
    return { environment: await environmentView(sql, id) };
  });

  /**
   * "Test the environment": a trainer's own project in it, to open in the lab. It starts from the files
   * sent along (a task's starting files, e.g. its workplace scenario) or else the language's starter files.
   */
  app.post("/v1/lab-environments/:id/probe", teaching, async (req, reply): Promise<{ project: LabProject }> => {
    const { id } = IdParams.parse(req.params);
    const { files } = parseBody(ProbeRequest, req.body ?? {});
    const env = await readable(req.user.tid, id);
    if (env.latest.imageStatus !== "ready")
      throw new HttpError(409, "lab_environment_not_ready", "the environment's image is not built yet");
    const language = (
      env.latest.resolution.devcontainer.customizations as { academy: { language: LabProjectLanguage } }
    ).academy.language;
    const user = req.user;
    const project = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [made] = await tx<{ id: string }[]>`
        insert into lab_projects (tenant_id, owner_id, title, language, files, environment_version_id, probe_of)
        values (${user.tid}, ${user.sub}, ${`${env.title} · test`.slice(0, 200)}, ${language}, ${tx.json(files && Object.keys(files).length ? files : labStarterFiles(language))}, ${env.latest.id}, ${env.id})
        returning id
      `;
      return loadProject(tx, userActor(user), made!.id, true);
    });
    return reply.status(201).send({ project: toProject(project) });
  });

  app.get("/v1/admin/lab-environment-settings", admins, async (req) => ({
    settings: await orgSettingsOf(sql, req.user.tid),
  }));

  app.put("/v1/admin/lab-environment-settings", admins, async (req) => {
    const body = parseBody(OrgEnvironmentSettings, req.body);
    const known = new Set(catalogView(await loadCatalog(sql)).blocks.map((b) => b.key));
    const unknown = (body.blocks ?? []).filter((b) => !known.has(b));
    if (unknown.length)
      throw new HttpError(400, "validation_failed", `blocks: not in the catalogue: ${unknown.join(", ")}`);
    await sql`
      insert into lab_org_environment_settings (tenant_id, blocks, resources, updated_by)
      values (${req.user.tid}, ${body.blocks}, ${body.resources}, ${req.user.sub})
      on conflict (tenant_id) do update set blocks = excluded.blocks, resources = excluded.resources, updated_by = excluded.updated_by, updated_at = now()
    `;
    await record(req.user, "lab_environment.settings", `tenant:${req.user.tid}`, {
      blocks: body.blocks,
      resources: body.resources,
    });
    return { settings: await orgSettingsOf(sql, req.user.tid) };
  });
}
