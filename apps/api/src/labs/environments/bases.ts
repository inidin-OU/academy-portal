import { EnvSpec as EnvSpecSchema, type EnvSpec } from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { IMAGES_IN_USE } from "../in-use.js";
import { imageTag, nodeImagesTables } from "../node-images.js";

/**
 * Courses keep their lab image version (ADR 0517). An environment's image builds on a fixed version of
 * its base (and of the relay), named by its versioned tag; a new base version that some node runs gives
 * every environment a new version, and running courses keep the one they took.
 */

/** A versioned tag of the platform's images, as imageTag writes it. */
const PLATFORM_TAG = /academy-img\/platform\/([a-z0-9-]+):v(\d+)-([0-9a-f]{16})/g;

/**
 * The base versions environments build on now: per platform image (not archived) the highest version an
 * active node runs, as key → versioned tag. Empty without the console's lab image tables: then every image
 * builds on `:latest`, as before.
 */
export async function currentBases(sql: Sql | Tx): Promise<Map<string, string>> {
  if (!(await nodeImagesTables(sql as Sql))) return new Map();
  const rows = await sql<{ key: string; number: number; recipeHash: string }[]>`
    select distinct on (i.key) i.key, v.number, v.recipe_hash
    from lab_images i
    join lab_node_images ni on ni.image_id = i.id
    join lab_image_versions v on v.id = ni.active_version
    join lab_nodes n on n.id = ni.node_id and n.status = 'active'
    where i.tenant_id is null and i.archived_at is null
    order by i.key, v.number desc`;
  return new Map(rows.map((r) => [r.key, imageTag(null, r.key, r.number, r.recipeHash)]));
}

/** The platform's image versions a Dockerfile names by their versioned tags (its FROM and COPY --from). */
export async function baseVersionIds(sql: Sql | Tx, dockerfile: string): Promise<string[]> {
  const named = [...dockerfile.matchAll(PLATFORM_TAG)].map(([, key, number, hash]) => ({
    key,
    number: Number(number),
    hash,
  }));
  if (named.length === 0 || !(await nodeImagesTables(sql as Sql))) return [];
  const rows = await sql<{ id: string }[]>`
    select v.id from lab_image_versions v join lab_images i on i.id = v.image_id
    join jsonb_to_recordset(${JSON.stringify(named)}::text::jsonb) as n(key text, number int, hash text)
      on n.key = i.key and n.number = v.number and n.hash = v.recipe_hash
    where i.tenant_id is null`;
  return rows.map((r) => r.id);
}

/** The hashes of the environment images a node keeps; it removes its others once no session uses them. */
export async function environmentImagesInUse(sql: Sql): Promise<string[]> {
  const rows = await sql<{ hash: string }[]>`${sql.unsafe(IMAGES_IN_USE)}`;
  return rows.map((r) => r.hash);
}

/**
 * Brings every environment onto the bases running now: each whose newest version builds on others gets a
 * new version with the same choice (addEnvironmentVersion makes none when nothing changed). Run after a
 * node first runs a new version of a platform image, and at the start. A choice the catalogue no longer
 * allows stays as it is; that is in the result.
 */
export async function refreshEnvironments(
  sql: Sql,
  addVersion: (sql: Sql, id: string, spec: EnvSpec) => Promise<{ version: number; created: boolean }>,
): Promise<{ created: number; refused: { environmentId: string; error: string }[] }> {
  const newest = await sql<{ environmentId: string; spec: EnvSpec }[]>`
    select distinct on (environment_id) environment_id, spec from lab_environment_versions
    order by environment_id, version desc`;
  let created = 0;
  const refused: { environmentId: string; error: string }[] = [];
  for (const env of newest) {
    try {
      if ((await addVersion(sql, env.environmentId, EnvSpecSchema.parse(env.spec))).created) created++;
    } catch (err) {
      refused.push({ environmentId: env.environmentId, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { created, refused };
}
