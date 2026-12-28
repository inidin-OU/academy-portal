/**
 * An organisation's own lab images (ADR 0493 K5): where the platform allows it (the console's switch,
 * tenants.lab_images_allowed), the organisation's administrators make images from the platform's
 * (as a copy) or from a Dockerfile of their own, save versions, and choose the version each of the
 * organisation's OWN lab nodes is to have (plan E7: never a node of the shared pool). The node builds it
 * and runs it once its smoke test passed under gVisor, as for the platform's images. The tables are the
 * console's (its migration 0032); a version is only text (at most 1 MB), never a built image.
 */

import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission, type Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { recipeHash } from "../../labs/recipes.js";
import { IMAGE_BUILD_LEASE_MINUTES, nodeImagesTables } from "../../labs/node-images.js";
import { findingsByImage } from "./org-image-findings.js";
import { orgImageSecurityRoutes, securityBuildsByImage } from "./org-image-security.js";

const KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PATH = /^[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/;
const MAX_BYTES = 1024 * 1024;

const File = z.union([
  z.object({ path: z.string().regex(PATH).max(200), text: z.string().max(MAX_BYTES) }).strict(),
  z.object({ path: z.string().regex(PATH).max(200), base64: z.string().max(2 * MAX_BYTES) }).strict(),
]);
const Recipe = z.object({
  files: z.array(File).min(1).max(64),
  smoke: z.string().trim().max(2000).nullable().default(null),
});
const Create = z.object({
  key: z.string().regex(KEY),
  title: z.string().trim().min(1).max(120),
  copyOf: z.uuid().optional(),
  recipe: Recipe.optional(),
});

interface Kept {
  files: Record<string, string>;
  smoke: string | null;
}

/** The page's files as a version keeps them, checked: a Dockerfile, each path once, at most 1 MB. */
export function keptRecipe(body: z.infer<typeof Recipe>): { recipe: Kept; hash: string; bytes: number } {
  const files: Record<string, string> = {};
  for (const f of body.files) {
    if (files[f.path] !== undefined)
      throw new HttpError(400, "lab_image_file_twice", `the file ${f.path} is there twice`);
    files[f.path] = "text" in f ? Buffer.from(f.text, "utf8").toString("base64") : f.base64;
  }
  if (!files.Dockerfile) throw new HttpError(400, "lab_image_no_dockerfile", "a recipe needs a Dockerfile");
  const contents = Object.entries(files).map(([path, b64]) => ({ path, content: Buffer.from(b64, "base64") }));
  const bytes = contents.reduce((n, f) => n + f.content.length, 0) + (body.smoke?.length ?? 0);
  if (bytes > MAX_BYTES)
    throw new HttpError(400, "lab_image_too_large", "a recipe is at most 1 MB: fetch large things in the Dockerfile");
  return { recipe: { files, smoke: body.smoke || null }, hash: recipeHash(contents), bytes };
}

type NodeState = "waiting" | "building" | "active" | "failed" | "removing";
/** A node's state for an image, as claimImageBuild hands builds out. */
export function nodeState(
  r: {
    wanted: number | null;
    active: number | null;
    buildNumber: number | null;
    rebuildRequestedAt: Date | null;
    buildStartedAt: Date | null;
    buildFinishedAt: Date | null;
    buildOk: boolean | null;
  },
  now = Date.now(),
): NodeState {
  if (r.wanted === null) return "removing";
  if (!r.buildFinishedAt && r.buildStartedAt && now - r.buildStartedAt.getTime() < IMAGE_BUILD_LEASE_MINUTES * 60_000)
    return "building";
  if (r.active === r.wanted && !(r.rebuildRequestedAt && r.rebuildRequestedAt > (r.buildStartedAt ?? new Date(0))))
    return "active";
  if (r.buildNumber === r.wanted && r.buildOk === false) return "failed";
  return "waiting";
}

/** Whether the platform allows the organisation its own images (the column comes with migration 0516). */
async function allowed(sql: Sql, tenantId: string): Promise<boolean> {
  const [t] = await sql<{ on: boolean | null }[]>`
    select (to_jsonb(t)->>'lab_images_allowed')::boolean as on from tenants t where t.id = ${tenantId}`;
  return !!t?.on && (await nodeImagesTables(sql));
}

async function view(sql: Sql, tenantId: string) {
  const nodes = await sql<{ id: string; name: string; status: string }[]>`
    select id, name, status from lab_nodes where tenant_id = ${tenantId} and status <> 'removed' order by name`;
  const platform = await sql<{ id: string; key: string; title: string; latest: number | null }[]>`
    select i.id, i.key, i.title, (select max(v.number) from lab_image_versions v where v.image_id = i.id) as latest
    from lab_images i where i.tenant_id is null and i.archived_at is null order by i.key`;
  const images = await sql<{ id: string; key: string; title: string; archivedAt: Date | null }[]>`
    select id, key, title, archived_at from lab_images where tenant_id = ${tenantId} order by archived_at nulls first, key`;
  const ids = images.map((i) => i.id);
  const versions = ids.length
    ? await sql<{ imageId: string; number: number; recipeHash: string; sizeBytes: number; createdAt: Date }[]>`
        select image_id, number, recipe_hash, size_bytes, created_at from lab_image_versions
        where image_id = any(${ids}::uuid[]) order by number desc`
    : [];
  const rows = ids.length
    ? await sql<
        {
          imageId: string;
          nodeId: string;
          wanted: number | null;
          active: number | null;
          buildNumber: number | null;
          rebuildRequestedAt: Date | null;
          buildStartedAt: Date | null;
          buildFinishedAt: Date | null;
          buildOk: boolean | null;
          buildLog: string | null;
          builtAt: Date | null;
          sizeMb: number | null;
        }[]
      >`
        select ni.image_id, ni.node_id, w.number as wanted, a.number as active, b.number as build_number,
          ni.rebuild_requested_at, ni.build_started_at, ni.build_finished_at, ni.build_ok, ni.build_log, ni.built_at, ni.size_mb
        from lab_node_images ni
        left join lab_image_versions w on w.id = ni.wanted_version
        left join lab_image_versions a on a.id = ni.active_version
        left join lab_image_versions b on b.id = ni.build_version
        where ni.image_id = any(${ids}::uuid[])`
    : [];
  const findings = await findingsByImage(sql, tenantId);
  const builds = await securityBuildsByImage(sql, tenantId);
  return {
    allowed: true,
    nodes,
    platform,
    images: images.map((i) => {
      const mine = versions.filter((v) => v.imageId === i.id);
      return {
        id: i.id,
        key: i.key,
        title: i.title,
        archivedAt: i.archivedAt?.toISOString() ?? null,
        // The security watch's open findings for it (ADR 0528).
        findings: findings.get(i.key) ?? [],
        // Its security builds, newest first, with the console's check per finding (ADR 0602).
        securityBuilds: builds.get(i.id) ?? [],
        versions: mine.map((v) => ({
          number: v.number,
          recipeHash: v.recipeHash,
          sizeBytes: v.sizeBytes,
          createdAt: v.createdAt.toISOString(),
        })),
        nodes: rows
          .filter((r) => r.imageId === i.id)
          .map((r) => ({
            nodeId: r.nodeId,
            wanted: r.wanted,
            active: r.active,
            state: nodeState(r),
            outdated: r.wanted !== null && !!mine[0] && r.wanted < mine[0].number,
            builtAt: r.builtAt?.toISOString() ?? null,
            sizeMb: r.sizeMb,
            log: r.buildLog,
          })),
      };
    }),
  };
}

/** Registers the routes of an organisation's own lab images under Verwalten → Lab-Images, for its administrators. */
export async function orgImageRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const record = (claims: Claims, action: string, target: string, details: Record<string, unknown> = {}) =>
    withTenant(sql, { tenantId: claims.tid }, (tx) =>
      audit(tx, { tenantId: claims.tid, actorId: claims.sub, action, target, details }),
    );
  /** Only while the platform allows it; the page says who switches it on. */
  const need = async (tenantId: string) => {
    if (!(await allowed(sql, tenantId)))
      throw new HttpError(
        403,
        "lab_images_off",
        "the platform hasn't switched own lab images on for this organisation",
      );
  };
  /** One of the organisation's own images. */
  const own = async (tenantId: string, id: string) => {
    const [image] = await sql<{ id: string; key: string; archivedAt: Date | null }[]>`
      select id, key, archived_at from lab_images where id = ${id} and tenant_id = ${tenantId}`;
    if (!image) throw notFound("image");
    return image;
  };
  /** A version's next number, from a recipe. */
  const addVersion = async (imageId: string, made: { recipe: Kept; hash: string; bytes: number }, by: string) => {
    const [v] = await sql<{ number: number }[]>`
      insert into lab_image_versions (image_id, number, recipe, recipe_hash, size_bytes, created_by)
      select ${imageId}, coalesce(max(number), 0) + 1, ${sql.json(made.recipe as never)}, ${made.hash}, ${made.bytes}, ${by}
      from lab_image_versions where image_id = ${imageId}
      returning number`;
    if (!v) throw new HttpError(500, "lab_image_version_failed", "the version could not be made");
    return v.number;
  };

  app.get("/v1/admin/lab-images", admins, async (req) =>
    (await allowed(sql, req.user.tid)) ? view(sql, req.user.tid) : { allowed: false },
  );

  // A version's files, of the organisation's image or of a platform image to start from.
  app.get<{ Params: { id: string; number: string } }>(
    "/v1/admin/lab-images/:id/versions/:number",
    admins,
    async (req) => {
      await need(req.user.tid);
      const { id, number } = z.object({ id: z.uuid(), number: z.coerce.number().int().min(1) }).parse(req.params);
      const [v] = await sql<{ recipe: Kept }[]>`
      select v.recipe from lab_image_versions v join lab_images i on i.id = v.image_id
      where i.id = ${id} and (i.tenant_id = ${req.user.tid} or i.tenant_id is null) and v.number = ${number}`;
      if (!v) throw notFound("version");
      const files = Object.entries(v.recipe.files).map(([path, base64]) => {
        const buf = Buffer.from(base64, "base64");
        const text = buf.toString("utf8");
        return Buffer.from(text, "utf8").equals(buf) && !text.includes("\u0000") ? { path, text } : { path, base64 };
      });
      return { number, smoke: v.recipe.smoke, files };
    },
  );

  // A new image: a copy of a platform image's (or an own image's) newest version, or a Dockerfile of its own.
  app.post("/v1/admin/lab-images", admins, async (req, reply) => {
    await need(req.user.tid);
    const body = parseBody(Create, req.body);
    let made: { recipe: Kept; hash: string; bytes: number };
    if (body.copyOf) {
      const [v] = await sql<{ recipe: Kept; recipeHash: string; sizeBytes: number }[]>`
        select v.recipe, v.recipe_hash, v.size_bytes from lab_image_versions v join lab_images i on i.id = v.image_id
        where i.id = ${body.copyOf} and (i.tenant_id = ${req.user.tid} or i.tenant_id is null)
        order by v.number desc limit 1`;
      if (!v) throw notFound("image");
      made = { recipe: v.recipe, hash: v.recipeHash, bytes: v.sizeBytes };
    } else if (body.recipe) made = keptRecipe(body.recipe);
    else throw new HttpError(400, "lab_image_no_recipe", "give an image to copy or a recipe");
    const [image] = await sql<{ id: string }[]>`
      insert into lab_images (tenant_id, key, title) values (${req.user.tid}, ${body.key}, ${body.title})
      on conflict (tenant_id, key) do nothing returning id`;
    if (!image) throw new HttpError(409, "lab_image_key_taken", `there is an image ${body.key} already`);
    await addVersion(image.id, made, req.user.sub);
    await record(req.user, "lab_image_created", `lab_image:${image.id}`, {
      key: body.key,
      copyOf: body.copyOf ?? null,
    });
    return reply.code(201).send({ id: image.id, ...(await view(sql, req.user.tid)) });
  });

  app.post<{ Params: { id: string } }>("/v1/admin/lab-images/:id/versions", admins, async (req, reply) => {
    await need(req.user.tid);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const image = await own(req.user.tid, id);
    if (image.archivedAt) throw new HttpError(409, "lab_image_archived", "the image is archived");
    const number = await addVersion(id, keptRecipe(parseBody(Recipe, req.body)), req.user.sub);
    await record(req.user, "lab_image_version", `lab_image:${id}`, { key: image.key, number });
    return reply.code(201).send({ number, ...(await view(sql, req.user.tid)) });
  });

  await orgImageNodeRoutes(app, { sql, need, own, record });
  await orgImageSecurityRoutes(app, { sql, need, own, record, view: (tenantId) => view(sql, tenantId) });
}

type Helpers = {
  sql: Sql;
  need: (tenantId: string) => Promise<void>;
  own: (tenantId: string, id: string) => Promise<{ id: string; key: string; archivedAt: Date | null }>;
  record: (claims: Claims, action: string, target: string, details?: Record<string, unknown>) => Promise<unknown>;
};

/** Which version each of the organisation's own nodes is to have, a rebuild there, and archiving. */
async function orgImageNodeRoutes(app: FastifyInstance, { sql, need, own, record }: Helpers) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  // Which version one of the organisation's own nodes is to have; null: it drops the image.
  app.put<{ Params: { id: string; nodeId: string } }>("/v1/admin/lab-images/:id/nodes/:nodeId", admins, async (req) => {
    await need(req.user.tid);
    const { id, nodeId } = z.object({ id: z.uuid(), nodeId: z.uuid() }).parse(req.params);
    const { version } = parseBody(z.object({ version: z.number().int().min(1).nullable() }), req.body);
    const image = await own(req.user.tid, id);
    const [node] =
      await sql`select 1 from lab_nodes where id = ${nodeId} and tenant_id = ${req.user.tid} and status <> 'removed'`;
    if (!node) throw new HttpError(404, "lab_node_not_own", "the organisation has no such lab node");
    if (version === null) {
      await sql`update lab_node_images set wanted_version = null where node_id = ${nodeId} and image_id = ${id}`;
    } else {
      if (image.archivedAt) throw new HttpError(409, "lab_image_archived", "the image is archived");
      const [v] = await sql<
        { id: string }[]
      >`select id from lab_image_versions where image_id = ${id} and number = ${version}`;
      if (!v) throw notFound("version");
      await sql`
        insert into lab_node_images (node_id, image_id, wanted_version, assigned_by)
        values (${nodeId}, ${id}, ${v.id}, ${req.user.sub})
        on conflict (node_id, image_id) do update set wanted_version = excluded.wanted_version,
          assigned_by = excluded.assigned_by, assigned_at = now()`;
    }
    await record(req.user, "lab_image_assigned", `lab_image:${id}`, { key: image.key, node: nodeId, version });
    return view(sql, req.user.tid);
  });

  app.post<{ Params: { id: string; nodeId: string } }>(
    "/v1/admin/lab-images/:id/nodes/:nodeId/rebuild",
    admins,
    async (req) => {
      await need(req.user.tid);
      const { id, nodeId } = z.object({ id: z.uuid(), nodeId: z.uuid() }).parse(req.params);
      await own(req.user.tid, id);
      const rows = await sql`
        update lab_node_images ni set rebuild_requested_at = now()
        from lab_nodes n
        where ni.node_id = ${nodeId} and ni.image_id = ${id} and ni.wanted_version is not null
          and n.id = ni.node_id and n.tenant_id = ${req.user.tid}
        returning 1`;
      if (!rows.length)
        throw new HttpError(404, "lab_node_not_own", "the image isn't on such a node of the organisation");
      await record(req.user, "lab_image_rebuild", `lab_image:${id}`, { node: nodeId });
      return view(sql, req.user.tid);
    },
  );

  // Archived only once no node is to have it; back again as it was.
  app.post<{ Params: { id: string } }>("/v1/admin/lab-images/:id/archive", admins, async (req) => {
    await need(req.user.tid);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { archived } = parseBody(z.object({ archived: z.boolean() }), req.body);
    const image = await own(req.user.tid, id);
    if (archived) {
      const [used] = await sql`select 1 from lab_node_images where image_id = ${id} and wanted_version is not null`;
      if (used) throw new HttpError(409, "lab_image_in_use", "take the image off its nodes first");
    }
    await sql`update lab_images set archived_at = ${archived ? sql`now()` : null} where id = ${id}`;
    await record(req.user, archived ? "lab_image_archived" : "lab_image_unarchived", `lab_image:${id}`, {
      key: image.key,
    });
    return view(sql, req.user.tid);
  });
}
