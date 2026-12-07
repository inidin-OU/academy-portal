import type { EnvironmentView, EnvResolution, EnvSpec, EnvTemplateSummary, EnvVersionView } from "@academy/contracts";
import { EnvSpec as EnvSpecSchema } from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { baseVersionIds, currentBases } from "./bases.js";
import { loadCatalog } from "./catalog-db.js";
import { resolveEnvironment } from "./resolve.js";

/**
 * Lab environments and their versions (ADR 0183). Every version records its choice and what it
 * resolved to; its image is the one of its hash, made once for everyone with the same choice.
 */

interface EnvRow {
  id: string;
  tenantId: string | null;
  key: string;
  title: string;
  description: string;
  template: boolean;
  updatedAt: Date;
}

interface VersionRow {
  id: string;
  version: number;
  spec: EnvSpec;
  resolution: EnvResolution;
  hash: string;
  createdAt: Date;
  imageStatus: EnvVersionView["imageStatus"] | null;
  imageError: string | null;
  builtAt: Date | null;
}

const versionView = (v: VersionRow): EnvVersionView => ({
  id: v.id,
  version: v.version,
  spec: v.spec,
  resolution: v.resolution,
  imageStatus: v.imageStatus ?? "pending",
  imageError: v.imageError,
  builtAt: v.builtAt?.toISOString() ?? null,
  createdAt: v.createdAt.toISOString(),
});

const versionsOf = (sql: Sql, environmentId: string) => sql<VersionRow[]>`
  select v.id, v.version, v.spec, v.resolution, v.hash, v.created_at, i.status as image_status, i.error as image_error, i.built_at
  from lab_environment_versions v left join lab_environment_images i on i.hash = v.hash
  where v.environment_id = ${environmentId}
  order by v.version desc
`;

/** The image of a choice, waiting to be built when it is new, with the base versions it builds on (ADR 0517). */
async function ensureImage(sql: Sql | Tx, resolution: EnvResolution): Promise<void> {
  const bases = await baseVersionIds(sql, resolution.dockerfile);
  await sql`
    insert into lab_environment_images (hash, image, dockerfile, smoke, bases)
    values (${resolution.hash}, ${resolution.image}, ${resolution.dockerfile}, ${sql.json(resolution.smoke)}, ${bases}::uuid[])
    on conflict (hash) do nothing
  `;
}

/** A choice resolved with the catalogue as the console keeps it (ADR 0493, K4c) and on the bases running now (ADR 0517). */
async function resolveNow(sql: Sql, spec: EnvSpec): Promise<EnvResolution> {
  return resolveEnvironment(spec, await loadCatalog(sql), await currentBases(sql));
}

export async function environmentView(sql: Sql, id: string): Promise<EnvironmentView> {
  const [env] = await sql<
    EnvRow[]
  >`select id, tenant_id, key, title, description, template, updated_at from lab_environments where id = ${id}`;
  if (!env) throw notFound("environment");
  const versions = await versionsOf(sql, id);
  return {
    ...env,
    updatedAt: env.updatedAt.toISOString(),
    latest: versionView(versions[0]!),
    versions: versions.length,
  };
}

export async function createEnvironment(
  sql: Sql,
  input: { tenantId: string | null; key: string; title: string; description: string; template: boolean; spec: EnvSpec },
  actor: string | null,
): Promise<string> {
  const resolution = await resolveNow(sql, input.spec);
  return sql.begin(async (tx) => {
    const [env] = await tx<{ id: string }[]>`
      insert into lab_environments (tenant_id, key, title, description, template, created_by)
      values (${input.tenantId}, ${input.key}, ${input.title}, ${input.description}, ${input.template}, ${actor})
      on conflict do nothing
      returning id
    `;
    if (!env) throw new HttpError(409, "env_key_taken", `there is an environment ${input.key} already`);
    await tx`
      insert into lab_environment_versions (environment_id, version, spec, resolution, hash)
      values (${env.id}, 1, ${tx.json(input.spec as never)}, ${tx.json(resolution as never)}, ${resolution.hash})
    `;
    await ensureImage(tx, resolution);
    return env.id;
  });
}

export async function updateEnvironment(
  sql: Sql,
  id: string,
  patch: { title?: string; description?: string; template?: boolean },
): Promise<void> {
  const [row] = await sql`
    update lab_environments set title = coalesce(${patch.title ?? null}, title), description = coalesce(${patch.description ?? null}, description),
      template = coalesce(${patch.template ?? null}, template), updated_at = now()
    where id = ${id} returning id
  `;
  if (!row) throw notFound("environment");
}

/** A new version, unless the choice resolves to what the latest already is. */
export async function addEnvironmentVersion(
  sql: Sql,
  id: string,
  spec: EnvSpec,
): Promise<{ version: number; created: boolean }> {
  const resolution = await resolveNow(sql, EnvSpecSchema.parse(spec));
  return sql.begin(async (tx) => {
    const [env] = await tx<{ id: string }[]>`select id from lab_environments where id = ${id} for update`;
    if (!env) throw notFound("environment");
    const [latest] = await tx<{ version: number; hash: string }[]>`
      select version, hash from lab_environment_versions where environment_id = ${id} order by version desc limit 1
    `;
    if (latest?.hash === resolution.hash) return { version: latest.version, created: false };
    const version = (latest?.version ?? 0) + 1;
    await tx`
      insert into lab_environment_versions (environment_id, version, spec, resolution, hash)
      values (${id}, ${version}, ${tx.json(spec as never)}, ${tx.json(resolution as never)}, ${resolution.hash})
    `;
    await tx`update lab_environments set updated_at = now() where id = ${id}`;
    await ensureImage(tx, resolution);
    return { version, created: true };
  });
}

/** Builds the latest version's image again: after a failure, or (with force) after the catalogue's recipe was fixed. */
export async function rebuildEnvironment(sql: Sql, id: string, force: boolean): Promise<void> {
  const [latest] = await sql<{ hash: string; status: string }[]>`
    select v.hash, i.status from lab_environment_versions v join lab_environment_images i on i.hash = v.hash
    where v.environment_id = ${id} order by v.version desc limit 1
  `;
  if (!latest) throw notFound("environment");
  if (latest.status === "building" || latest.status === "pending") return;
  if (latest.status === "ready" && !force)
    throw new HttpError(409, "env_image_ready", "the image is built; rebuild it only on purpose (force)");
  await sql`update lab_environment_images set status = 'pending', error = null, node_id = null, lease_until = null where hash = ${latest.hash}`;
  // Every node builds it anew (ADR 0493).
  await sql`delete from lab_node_environment_images where hash = ${latest.hash}`;
}

/** The platform's templates whose latest image is built: what a new project in the lab can be made in. */
export async function readyTemplates(sql: Sql): Promise<EnvTemplateSummary[]> {
  return sql<EnvTemplateSummary[]>`
    select distinct on (e.id) e.id, e.key, e.title, e.description, v.spec->>'base' as base,
      v.resolution->'devcontainer'->'customizations'->'academy'->>'language' as language, (v.resolution->>'places')::int as places
    from lab_environments e
    join lab_environment_versions v on v.environment_id = e.id
    join lab_environment_images i on i.hash = v.hash
    where e.tenant_id is null and e.template and i.status = 'ready'
    order by e.id, v.version desc
  `.then((rows) => [...rows].sort((a, b) => a.title.localeCompare(b.title)));
}
