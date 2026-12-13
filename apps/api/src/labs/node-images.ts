/**
 * Lab images built on the nodes (ADR 0493). The console's tables (its migration 0032) hold only
 * descriptions: images, their versions (a recipe's files and its smoke test) and which version each
 * node is to have. A node builds the version assigned to it, tests it under gVisor and answers; on
 * success that version is the node's active one. The built images stay on the node only.
 *
 * The portal's part: the templates its update reads from its checkout (once a key's first image),
 * handing a build to a node, noting the outcome, and telling the node which images to keep.
 *
 * Since ADR 0517 a node also keeps the older versions of the platform's images that the environments in
 * use build on (held versions, the console's lab_node_image_holds), and builds them when it lacks them.
 * A version is never built anew by itself: its base's security fixes come with a new version.
 *
 * Since ADR 0602 a security build (the console's lab_security_builds, its ADR 0028) is built by every node that has
 * its image, beside the version the node runs and without docker's cache, before anyone takes it on: the console
 * checks the packages the node reports. Taking it on is choosing it for the node, as for any version.
 */

import type { z } from "zod";
import type { Sql } from "../db/client.js";
import type { BaseRecipe } from "./recipes.js";
import { BASES_IN_USE } from "./in-use.js";
import type { ImageBuildJob, ImageBuildOutcome, KeepImages } from "./node-protocol.js";

/** A build without an answer for this long counts as lost and is handed out again. */
export const IMAGE_BUILD_LEASE_MINUTES = 90;
/** The tags a node gives a version: academy-img/<owner>/<key>:v<number>-<hash>. */
export const IMAGE_REPOSITORY = "academy-img";

type Job = z.infer<typeof ImageBuildJob>;
type Outcome = z.infer<typeof ImageBuildOutcome>;
type Keep = z.infer<typeof KeepImages>;

/** A recipe as the tables keep it. */
interface Recipe {
  files: Record<string, string>;
  smoke: string | null;
}

/** Bytes of a recipe: its files as they are (not their base64) and its smoke test. */
export const recipeBytes = (r: Recipe) =>
  Object.values(r.files).reduce((n, b64) => n + Buffer.from(b64, "base64").length, 0) + (r.smoke?.length ?? 0);

/** Whether the console made the tables (its migration 0032); without them nothing here runs. */
export async function nodeImagesTables(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ there: boolean }[]>`select to_regclass('lab_node_images') is not null as there`;
  return !!row?.there;
}

export const imageTag = (tenantId: string | null, key: string, number: number, hash: string) =>
  `${IMAGE_REPOSITORY}/${tenantId ?? "platform"}/${key}:v${number}-${hash}`;

/**
 * The templates of this checkout (infra/lab-images/), run by the update (lab-templates-cli.ts), never
 * while the system runs: each template's row is the checkout's now, one gone from the checkout goes.
 * A key the platform has never had an image of gets its first image with the template as version 1,
 * once: an image archived or changed later is the operator's, and an update never touches it.
 */
export async function importTemplates(
  sql: Sql,
  recipes: BaseRecipe[],
): Promise<{ templates: number; created: string[] }> {
  const created: string[] = [];
  await sql.begin(async (tx) => {
    for (const r of recipes) {
      const recipe: Recipe = { files: r.files, smoke: r.smoke };
      const bytes = recipeBytes(recipe);
      await tx`
        insert into lab_image_templates (key, recipe, recipe_hash, size_bytes, seen_at)
        values (${r.key}, ${tx.json(recipe as never)}, ${r.hash}, ${bytes}, now())
        on conflict (key) do update set recipe = excluded.recipe, recipe_hash = excluded.recipe_hash,
          size_bytes = excluded.size_bytes, seen_at = excluded.seen_at`;
      const [image] = await tx<{ id: string }[]>`
        insert into lab_images (tenant_id, key, title, template_key) values (null, ${r.key}, ${r.key}, ${r.key})
        on conflict (tenant_id, key) do nothing returning id`;
      if (!image) continue;
      await tx`
        insert into lab_image_versions (image_id, number, recipe, recipe_hash, size_bytes, from_template_hash)
        values (${image.id}, 1, ${tx.json(recipe as never)}, ${r.hash}, ${bytes}, ${r.hash})`;
      created.push(r.key);
    }
    const keys = recipes.map((r) => r.key);
    await tx`delete from lab_image_templates where not (key = any(${keys}::text[]))`;
  });
  return { templates: recipes.length, created };
}

/** What a build may be: a version wanted and not active, or a rebuild asked for. */
// Each test with coalesce: a null (a version never built) counts as false, not as unknown.
const OPEN = `ni.wanted_version is not null and (
    (ni.wanted_version is distinct from ni.active_version
      and not coalesce(ni.build_version = ni.wanted_version and ni.build_ok = false
        and ni.build_finished_at >= coalesce(ni.rebuild_requested_at, '-infinity'), false))
    or coalesce(ni.rebuild_requested_at > coalesce(ni.build_started_at, '-infinity'), false))
  and not coalesce(ni.build_finished_at is null and ni.build_started_at > now() - interval '${IMAGE_BUILD_LEASE_MINUTES} minutes', false)`;

/**
 * The next build for this node: of its rows the oldest assignment with something to build (a new
 * version before a rebuild asked for), then a held version it lacks (to a node that keeps them, `holds`).
 * Marks it started, so no other claim takes it.
 */
export async function claimImageBuild(
  sql: Sql,
  node: { id: string; status: string },
  proxy: string | null,
  holds = false,
): Promise<Job | undefined> {
  if (node.status !== "active") return undefined;
  if (!(await nodeImagesTables(sql))) return undefined;
  const wanted = await claimWanted(sql, node, proxy);
  if (wanted || !holds) return wanted;
  return claimHeld(sql, node, proxy);
}

async function claimWanted(sql: Sql, node: { id: string }, proxy: string | null): Promise<Job | undefined> {
  const trials = await securityBuildsTable(sql);
  const [row] = await sql<
    {
      imageId: string;
      versionId: string;
      tenantId: string | null;
      key: string;
      number: number;
      recipeHash: string;
      recipe: Recipe;
      noCache: boolean;
    }[]
  >`
    with next as (
      select ni.node_id, ni.image_id from lab_node_images ni
      where ni.node_id = ${node.id} and ${sql.unsafe(OPEN)}
      order by coalesce(ni.wanted_version = ni.active_version, false), ni.assigned_at
      limit 1
      for update skip locked
    )
    update lab_node_images ni set build_version = ni.wanted_version, build_started_at = now(), build_finished_at = null,
      build_ok = null, build_log = null
    from next, lab_image_versions v, lab_images i
    where ni.node_id = next.node_id and ni.image_id = next.image_id and v.id = ni.wanted_version and i.id = ni.image_id
    returning i.id as image_id, v.id as version_id, i.tenant_id, i.key, v.number, v.recipe_hash, v.recipe,
      ${trials ? sql.unsafe(WANTED_NO_CACHE) : sql`false`} as no_cache`;
  if (!row) return undefined;
  return {
    imageId: row.imageId,
    versionId: row.versionId,
    key: row.key,
    hash: row.recipeHash,
    files: row.recipe.files,
    smoke: row.recipe.smoke ?? null,
    tag: imageTag(row.tenantId, row.key, row.number, row.recipeHash),
    alias: row.tenantId === null,
    proxy,
    ...(row.noCache ? { noCache: true } : {}),
  };
}

/** Whether the console made the table of security builds (its migration 0046); without it there are none. */
export async function securityBuildsTable(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ there: boolean }[]>`select to_regclass('lab_security_builds') is not null as there`;
  return !!row?.there;
}

/**
 * A security build chosen for a node is built without cache unless the node built it already beside its version
 * (ADR 0602): then docker's cache holds exactly the image the console checked.
 */
const WANTED_NO_CACHE = `exists (select 1 from lab_security_builds sb where sb.version_id = v.id)
  and not exists (select 1 from lab_node_image_holds h where h.node_id = ni.node_id and h.version_id = v.id and h.build_ok)`;

/**
 * The security builds the node is to build beside the version it runs (SQL, one column `version_id`; ADR 0602): of
 * the images assigned to it, the image's newest version when it is a security build, until the node runs it. Once
 * chosen for the node, it stays held only if the node built it beside already, so it is not built twice.
 */
const trialsFor = (nodeId: string) => `
  select sb.version_id from lab_security_builds sb
  join lab_image_versions v on v.id = sb.version_id
  join lab_node_images ni on ni.image_id = v.image_id and ni.node_id = '${nodeId}'::uuid and ni.wanted_version is not null
  where sb.version_id is distinct from ni.active_version
    and v.number = (select max(x.number) from lab_image_versions x where x.image_id = v.image_id)
    and (sb.version_id is distinct from ni.wanted_version
      or exists (select 1 from lab_node_image_holds h where h.node_id = ni.node_id and h.version_id = sb.version_id))`;

/** Whether the console made the table of held versions (its migration 0038); without it no node holds any. */
export async function holdsTable(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ there: boolean }[]>`select to_regclass('lab_node_image_holds') is not null as there`;
  return !!row?.there;
}

/**
 * The versions this node is to hold (SQL, one column `version_id`): the platform's versions the environments
 * in use build on, of the images assigned to the node, other than the one it runs (ADR 0517).
 */
const heldFor = (nodeId: string, trials = false) => `
  select b.version_id from (${BASES_IN_USE}) b
  join lab_image_versions v on v.id = b.version_id
  join lab_images i on i.id = v.image_id and i.tenant_id is null
  join lab_node_images ni on ni.image_id = v.image_id and ni.node_id = '${nodeId}'::uuid and ni.wanted_version is not null
  where b.version_id is distinct from ni.active_version${
    trials
      ? `
  union ${trialsFor(nodeId)}`
      : ""
  }`;

/**
 * A held version the node lacks: one it never built, or whose build went unanswered past the lease. A failed
 * build is not handed out again by itself (the console shows its log); a new version is the way out.
 */
async function claimHeld(sql: Sql, node: { id: string }, proxy: string | null): Promise<Job | undefined> {
  if (!(await holdsTable(sql))) return undefined;
  const trials = await securityBuildsTable(sql);
  const [row] = await sql<
    {
      imageId: string;
      versionId: string;
      tenantId: string | null;
      key: string;
      number: number;
      recipeHash: string;
      recipe: Recipe;
      noCache: boolean;
    }[]
  >`
    with next as (
      select held.version_id from (${sql.unsafe(heldFor(node.id, trials))}) held
      left join lab_node_image_holds h on h.node_id = ${node.id} and h.version_id = held.version_id
      where h.version_id is null
        or (h.build_finished_at is null and h.build_started_at < now() - make_interval(mins => ${IMAGE_BUILD_LEASE_MINUTES}))
      limit 1
    ), taken as (
      insert into lab_node_image_holds (node_id, version_id, build_started_at)
      select ${node.id}, version_id, now() from next
      on conflict (node_id, version_id) do update set build_started_at = now(), build_finished_at = null, build_ok = null,
        build_log = null
      returning version_id
    )
    select i.id as image_id, v.id as version_id, i.tenant_id, i.key, v.number, v.recipe_hash, v.recipe,
      ${trials ? sql`exists (select 1 from lab_security_builds sb where sb.version_id = v.id)` : sql`false`} as no_cache
    from taken join lab_image_versions v on v.id = taken.version_id join lab_images i on i.id = v.image_id`;
  if (!row) return undefined;
  return {
    imageId: row.imageId,
    versionId: row.versionId,
    key: row.key,
    hash: row.recipeHash,
    files: row.recipe.files,
    smoke: row.recipe.smoke ?? null,
    // An organisation's image comes here only as a security build (ADR 0602); held versions are the platform's.
    tag: imageTag(row.tenantId, row.key, row.number, row.recipeHash),
    // A held version is never the one `academy-lab/<key>:latest` names: that stays the version the node runs.
    alias: false,
    proxy,
    ...(row.noCache ? { noCache: true } : {}),
  };
}

/**
 * The node's answer for a version it took: on success that version is the one the node runs (the one
 * before it goes once unused); else the version it ran stays, with the log beside it. For a held version
 * (ADR 0517) its row in lab_node_image_holds notes the same.
 */
export async function finishImageBuild(
  sql: Sql,
  node: { id: string },
  versionId: string,
  outcome: Outcome,
): Promise<boolean> {
  if (!(await nodeImagesTables(sql))) return false;
  const log = outcome.log.slice(-64_000);
  const rows = await sql`
    update lab_node_images set build_finished_at = now(), build_ok = ${outcome.ok}, build_log = ${log}
      ${outcome.ok ? sql`, active_version = build_version, built_at = now(), size_mb = ${outcome.sizeMb ?? null}` : sql``}
    where node_id = ${node.id} and build_version = ${versionId} and build_finished_at is null
    returning image_id`;
  const held =
    rows.length === 0 && (await holdsTable(sql))
      ? await sql`
          update lab_node_image_holds set build_finished_at = now(), build_ok = ${outcome.ok}, build_log = ${log}
            ${outcome.ok ? sql`, built_at = now(), size_mb = ${outcome.sizeMb ?? null}` : sql``}
          where node_id = ${node.id} and version_id = ${versionId} and build_finished_at is null
          returning version_id`
      : [];
  const done = rows.length > 0 || held.length > 0;
  if (done && outcome.ok && outcome.packages) await keepPackages(sql, node.id, versionId, outcome.packages);
  return done;
}

/**
 * The packages of the image the node just built, for the console's inventory (its ADR 0012): one row per node
 * and version, replaced by a new build of the same version. Not there before the console's migration 0036.
 */
async function keepPackages(sql: Sql, nodeId: string, versionId: string, packages: NonNullable<Outcome["packages"]>) {
  const [t] = await sql<{ ok: boolean }[]>`select to_regclass('lab_image_packages') is not null as ok`;
  if (!t?.ok) return;
  const items = packages.map((p) => ({ kind: "package", ecosystem: p.ecosystem, name: p.name, version: p.version }));
  await sql`
    insert into lab_image_packages (node_id, version_id, items, recorded_at)
    values (${nodeId}, ${versionId}, ${JSON.stringify(items)}::text::jsonb, now())
    on conflict (node_id, version_id) do update set items = excluded.items, recorded_at = excluded.recorded_at`;
}

/**
 * Which images the node keeps: per image the tag of the version it runs and of one it is building, and to a
 * node that holds versions (ADR 0517) those it holds, built or building. Rows the console let go
 * (wanted_version null) go here, and held versions no environment in use builds on any more: the node then
 * drops their images.
 */
export async function keepImages(sql: Sql, node: { id: string }, holds = false): Promise<Keep | undefined> {
  if (!(await nodeImagesTables(sql))) return undefined;
  await sql`delete from lab_node_images where node_id = ${node.id} and wanted_version is null`;
  const held = holds && (await holdsTable(sql)) ? await heldTags(sql, node.id) : new Map<string, string[]>();
  const rows = await sql<
    { imageId: string; tenantId: string | null; key: string; tags: { number: number; hash: string }[] }[]
  >`
    select i.id as image_id, i.tenant_id, i.key,
      coalesce(json_agg(json_build_object('number', v.number, 'hash', v.recipe_hash) order by v.number) filter (where v.id is not null), '[]'::json) as tags
    from lab_node_images ni
    join lab_images i on i.id = ni.image_id
    left join lab_image_versions v on v.id in (ni.active_version, case when ni.build_finished_at is null then ni.build_version end)
    where ni.node_id = ${node.id}
    group by i.id, i.tenant_id, i.key`;
  return rows.map((r) => ({
    id: r.imageId,
    tags: [...new Set(r.tags.map((t) => imageTag(r.tenantId, r.key, t.number, t.hash)))],
    ...(held.has(r.imageId) ? { held: held.get(r.imageId) } : {}),
  }));
}

/** Per image the tags of the versions the node holds; rows of versions no longer held go first. */
async function heldTags(sql: Sql, nodeId: string): Promise<Map<string, string[]>> {
  await sql`
    delete from lab_node_image_holds h where h.node_id = ${nodeId}
      and h.version_id not in (${sql.unsafe(heldFor(nodeId, await securityBuildsTable(sql)))})`;
  const rows = await sql<
    { imageId: string; tenantId: string | null; key: string; number: number; recipeHash: string }[]
  >`
    select i.id as image_id, i.tenant_id, i.key, v.number, v.recipe_hash
    from lab_node_image_holds h join lab_image_versions v on v.id = h.version_id join lab_images i on i.id = v.image_id
    where h.node_id = ${nodeId} and h.build_ok is not false
    order by v.number desc`;
  const out = new Map<string, string[]>();
  for (const r of rows)
    out.set(r.imageId, [...(out.get(r.imageId) ?? []), imageTag(r.tenantId, r.key, r.number, r.recipeHash)]);
  return out;
}
