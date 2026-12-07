/** The topics: their rows, summaries, creation and changes, the lab environment from the design, the competency graph. */
import type { z } from "zod";
import type {
  KitWorkPath,
  CreateKitTopicRequest,
  KitCompetencyInput,
  KitLabEnvironment,
  KitLanguage,
  KitLevel,
  KitPlanSummary,
  KitTopicSummary,
  LabLanguage,
  UpdateKitTopicRequest,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { envBase } from "../../labs/environments/catalog.js";
import { loadCatalog } from "../../labs/environments/catalog-db.js";
import { createEnvironment } from "../../labs/environments/store.js";
import { graphProblem, UNIT_FRAMEWORK } from "../rules.js";
import { REVISION_FORMAT } from "../revision.js";

// ── Topics ──

export interface TopicRow {
  id: string;
  key: string;
  title: string;
  description: string;
  language: KitLanguage;
  labLanguage: LabLanguage | null;
  runtimeVersion: string | null;
  labEnvironmentId: string | null;
  /** A language topic (ADR 0204). */
  targetLanguage: string | null;
  cefr: string | null;
  plan: KitPlanSummary | null;
  competencies: number;
  blocks: number;
  approvedBlocks: number;
  archivedAt: Date | null;
  sourcesOnly: boolean;
  updatedAt: Date;
  revision: string;
  tenantId: string | null;
  workPath: KitWorkPath;
}

/** The topics of one owner (ADR 0245): `tenantId` null, the platform's. */
export async function topicRows(sql: Sql, id?: string, owner?: { tenantId: string | null }): Promise<TopicRow[]> {
  return sql<TopicRow[]>`
    select t.id, t.key, t.title, t.description, t.language, t.lab_language, t.runtime_version, t.lab_environment_id, t.target_language, t.cefr, t.plan, t.archived_at, t.sources_only, t.updated_at,
           to_char(t.updated_at at time zone 'UTC', ${REVISION_FORMAT}) as revision, t.tenant_id, t.work_path,
           (select count(*)::int from kit_competencies c where c.topic_id = t.id) as competencies,
           (select count(*)::int from kit_blocks b where b.topic_id = t.id) as blocks,
           (select count(distinct v.block_id)::int from kit_block_versions v join kit_blocks b on b.id = v.block_id
             where b.topic_id = t.id and v.variant = 'base' and v.status = 'approved') as approved_blocks
    from kit_topics t
    where ${id ? sql`t.id = ${id}` : sql`true`} and ${owner ? sql`t.tenant_id is not distinct from ${owner.tenantId}` : sql`true`}
    order by t.title
  `;
}

export const topicSummary = (t: TopicRow): KitTopicSummary => ({
  id: t.id,
  key: t.key,
  title: t.title,
  workPath: t.workPath,
  language: t.language,
  labLanguage: t.labLanguage,
  runtimeVersion: t.runtimeVersion,
  targetLanguage: t.targetLanguage,
  cefr: t.cefr,
  competencies: t.competencies,
  blocks: t.blocks,
  approvedBlocks: t.approvedBlocks,
  archivedAt: t.archivedAt?.toISOString() ?? null,
  updatedAt: t.updatedAt.toISOString(),
  revision: t.revision,
});

export async function topicSummaries(sql: Sql, tenantId: string | null = null): Promise<KitTopicSummary[]> {
  return (await topicRows(sql, undefined, { tenantId })).map(topicSummary);
}

/** Deleted with its blocks, versions, projects, compositions, jobs and research; not while the factory works on it. */
export async function deleteTopic(sql: Sql, id: string): Promise<{ key: string; title: string }> {
  return sql.begin(async (tx) => {
    const [row] = await tx<
      { key: string; title: string }[]
    >`select key, title from kit_topics where id = ${id} for update`;
    if (!row) throw notFound("topic");
    const [busy] = await tx`select 1 from kit_jobs where topic_id = ${id} and status in ('queued', 'running')`;
    if (busy)
      throw new HttpError(409, "kit_topic_busy", "a job of the topic is working: cancel it or wait until it stops");
    // In this order: the blocks' and milestones' competency links don't cascade from the competencies.
    await tx`delete from kit_projects where topic_id = ${id}`;
    await tx`delete from kit_modules where topic_id = ${id}`;
    await tx`delete from kit_blocks where topic_id = ${id}`;
    await tx`delete from kit_topics where id = ${id}`;
    return row;
  });
}

/** A topic of the platform (always public) or of an organisation (internal unless it asks for public; ADR 0245). */
export async function createTopic(
  sql: Sql,
  body: CreateKitTopicRequest,
  by: string | null,
  tenantId: string | null = null,
): Promise<string> {
  const [taken] =
    await sql`select 1 from kit_topics where key = ${body.key} and tenant_id is not distinct from ${tenantId}`;
  if (taken) throw new HttpError(409, "kit_key_taken", `a topic with the key ${body.key} exists already`);
  const workPath: KitWorkPath = tenantId ? (body.workPath ?? "org_internal") : "public";
  const [row] = await sql<{ id: string }[]>`
    insert into kit_topics (key, title, description, language, lab_language, runtime_version, target_language, cefr, created_by, tenant_id, work_path)
    values (${body.key}, ${body.title}, ${body.description}, ${body.language}, ${body.labLanguage}, ${body.runtimeVersion}, ${body.targetLanguage}, ${body.cefr}, ${by},
            ${tenantId}, ${workPath})
    returning id
  `;
  return row!.id;
}

export async function updateTopic(sql: Sql, id: string, body: z.output<typeof UpdateKitTopicRequest>): Promise<void> {
  const [t] = await topicRows(sql, id);
  if (!t) throw notFound("topic");
  let labLanguage = body.labLanguage === undefined ? t.labLanguage : body.labLanguage;
  let runtimeVersion = body.runtimeVersion === undefined ? t.runtimeVersion : body.runtimeVersion;
  if (body.labEnvironmentId) {
    const env = await labEnvironment(sql, body.labEnvironmentId);
    const base = envBase(env.base, await loadCatalog(sql));
    if (!base)
      throw new HttpError(
        409,
        "kit_environment_unknown_base",
        `the environment's base ${env.base} is not in the catalogue`,
      );
    // The workplace lab (ADR 0549) runs no code examples: no topic is practised in it.
    if (base.language === "workplace" || (labLanguage && labLanguage !== base.language))
      throw new HttpError(
        409,
        "kit_environment_language",
        `the environment runs ${base.language}, the topic is practised in ${labLanguage ?? "code"}`,
      );
    // A topic without a lab language takes the environment's.
    labLanguage ??= base.language;
    runtimeVersion ??= base.version;
  }
  await sql`
    update kit_topics set
      title = ${body.title ?? t.title},
      description = ${body.description ?? t.description},
      lab_language = ${labLanguage},
      runtime_version = ${runtimeVersion},
      lab_environment_id = ${body.labEnvironmentId === undefined ? t.labEnvironmentId : body.labEnvironmentId},
      target_language = ${body.targetLanguage === undefined ? t.targetLanguage : body.targetLanguage},
      cefr = ${body.cefr === undefined ? t.cefr : body.cefr},
      sources_only = ${body.sourcesOnly ?? t.sourcesOnly},
      updated_at = now()
    where id = ${id}
  `;
}

/** A platform lab environment with its latest version and image, for a topic. */
export async function labEnvironment(sql: Sql, id: string): Promise<KitLabEnvironment> {
  const [e] = await sql<
    {
      id: string;
      key: string;
      title: string;
      versionId: string;
      version: number;
      spec: { base: string; blocks?: string[] };
      imageStatus: KitLabEnvironment["imageStatus"] | null;
    }[]
  >`
    select e.id, e.key, e.title, v.id as version_id, v.version, v.spec, i.status as image_status
    from lab_environments e
    join lateral (select id, version, spec, hash from lab_environment_versions where environment_id = e.id order by version desc limit 1) v on true
    left join lab_environment_images i on i.hash = v.hash
    where e.id = ${id} and e.tenant_id is null
  `;
  if (!e) throw new HttpError(404, "not_found", "no such platform lab environment");
  return {
    id: e.id,
    key: e.key,
    title: e.title,
    versionId: e.versionId,
    version: e.version,
    base: e.spec.base,
    blocks: e.spec.blocks ?? [],
    imageStatus: e.imageStatus ?? "pending",
  };
}

/** The platform environment whose latest version is exactly this choice (base and the same building blocks). */
export async function matchingEnvironment(
  sql: Sql,
  choice: { base: string; blocks: string[] },
): Promise<string | null> {
  const want = [...new Set(choice.blocks)].sort();
  const rows = await sql<{ id: string; spec: { base: string; blocks?: string[] } }[]>`
    select e.id, v.spec
    from lab_environments e
    join lateral (select spec from lab_environment_versions where environment_id = e.id order by version desc limit 1) v on true
    where e.tenant_id is null
    order by e.template desc, e.created_at
  `;
  const same = rows.find(
    (r) =>
      r.spec.base === choice.base && JSON.stringify([...new Set(r.spec.blocks ?? [])].sort()) === JSON.stringify(want),
  );
  return same?.id ?? null;
}

/**
 * The topic gets the environment its design chose: the platform's environment with exactly that
 * choice, or a new template made from it (its image is built by the lab, ADR 0183).
 */
export async function environmentFromDesign(
  sql: Sql,
  topicId: string,
  by: string | null,
): Promise<{ created: boolean }> {
  const topic = await topicOf(sql, topicId);
  const choice = topic.plan?.didactics.environment;
  if (!choice)
    throw new HttpError(409, "kit_design_without_environment", "the topic's design names no lab environment");
  const base = envBase(choice.base, await loadCatalog(sql));
  if (!base) throw new HttpError(409, "kit_environment_unknown_base", `the base ${choice.base} isn't in the catalogue`);
  let id = await matchingEnvironment(sql, choice);
  const created = !id;
  if (!id) {
    const framework = UNIT_FRAMEWORK[base.key];
    id = await createEnvironment(
      sql,
      {
        tenantId: null,
        key: `kit-${topic.key}`.slice(0, 60),
        title: topic.title,
        description: choice.why,
        template: true,
        spec: {
          base: base.key,
          blocks: choice.blocks,
          resources: "M",
          lifecycle: "session",
          preview: base.preview,
          tests: [
            ...base.tests,
            ...(framework && choice.blocks.includes(framework) ? (["unit-junit"] as const) : []),
            "static",
          ],
        },
      },
      by,
    );
  }
  await updateTopic(sql, topicId, { labEnvironmentId: id });
  return { created };
}

export async function topicOf(sql: Sql, id: string): Promise<TopicRow> {
  const [t] = await topicRows(sql, id);
  if (!t) throw notFound("topic");
  return t;
}

export interface CompetencyRow {
  id: string;
  key: string;
  title: string;
  observable: string;
  level: KitLevel;
  mandatory: boolean;
  evidence: string;
  requires: string[];
}

export async function competencyRows(sql: Sql, topicId: string): Promise<CompetencyRow[]> {
  return sql<CompetencyRow[]>`
    select c.id, c.key, c.title, c.observable, c.level, c.mandatory, c.evidence,
           coalesce((select array_agg(r.key order by r.position) from kit_competency_requires q join kit_competencies r on r.id = q.requires_id
                      where q.competency_id = c.id), '{}') as requires
    from kit_competencies c where c.topic_id = ${topicId} order by c.position
  `;
}

/**
 * Replaces the topic's graph. Keys stay stable (a competency keeps its id); one that is left out
 * goes, unless a block or milestone still uses it.
 */
export async function saveCompetencies(sql: Sql, topicId: string, competencies: KitCompetencyInput[]): Promise<void> {
  await topicOf(sql, topicId);
  const problem = graphProblem(competencies);
  if (problem) throw new HttpError(400, "kit_graph_invalid", problem);
  const keys = competencies.map((c) => c.key);
  const inUse = await sql<{ key: string }[]>`
    select distinct c.key from kit_competencies c
    where c.topic_id = ${topicId} and not (c.key = any(${keys}::text[]))
      and (exists (select 1 from kit_block_competencies b where b.competency_id = c.id)
           or exists (select 1 from kit_milestone_competencies m where m.competency_id = c.id))
    order by c.key
  `;
  if (inUse.length > 0)
    throw new HttpError(
      409,
      "kit_competency_in_use",
      `still used by a block or milestone: ${inUse.map((r) => r.key).join(", ")}`,
      { keys: inUse.map((r) => r.key) },
    );
  await sql.begin(async (tx) => {
    await tx`delete from kit_competencies where topic_id = ${topicId} and not (key = any(${keys}::text[]))`;
    for (const [position, c] of competencies.entries()) {
      await tx`
        insert into kit_competencies (topic_id, key, title, observable, level, mandatory, evidence, position)
        values (${topicId}, ${c.key}, ${c.title}, ${c.observable}, ${c.level}, ${c.mandatory}, ${c.evidence}, ${position})
        on conflict (topic_id, key) do update set title = excluded.title, observable = excluded.observable, level = excluded.level,
          mandatory = excluded.mandatory, evidence = excluded.evidence, position = excluded.position
      `;
    }
    await tx`delete from kit_competency_requires where competency_id in (select id from kit_competencies where topic_id = ${topicId})`;
    for (const c of competencies) {
      if (c.requires.length === 0) continue;
      await tx`
        insert into kit_competency_requires (competency_id, requires_id)
        select c.id, r.id from kit_competencies c join kit_competencies r on r.topic_id = c.topic_id and r.key = any(${c.requires}::text[])
        where c.topic_id = ${topicId} and c.key = ${c.key}
      `;
    }
    await tx`update kit_topics set updated_at = now() where id = ${topicId}`;
  });
}

/** Ids of the topic's competencies by key; unknown keys are refused. */
export async function competencyIds(sql: Sql, topicId: string, keys: readonly string[]): Promise<Map<string, string>> {
  const rows = await sql<
    { id: string; key: string }[]
  >`select id, key from kit_competencies where topic_id = ${topicId} and key = any(${[...keys]}::text[])`;
  const ids = new Map(rows.map((r) => [r.key, r.id]));
  const unknown = [...new Set(keys)].filter((k) => !ids.has(k));
  if (unknown.length > 0)
    throw new HttpError(400, "kit_competency_unknown", `not in the topic's graph: ${unknown.join(", ")}`, {
      keys: unknown,
    });
  return ids;
}
