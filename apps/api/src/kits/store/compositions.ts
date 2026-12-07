/** Compositions: a course pinned for a project, and how one reads. */
import type { z } from "zod";
import type {
  ComposeKitCourseRequest,
  KitCompositionView,
  KitLanguage,
  KitPart,
  KitVariant,
  KitVersionStatus,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { uncovered } from "../rules.js";
import { type TopicRow, topicOf, competencyRows } from "./topics.js";
import { blockRows } from "./blocks.js";
import { moduleRows, type ProjectRow, type MilestoneRow, milestoneRows, templateOf } from "./templates.js";
import {
  type TopicText,
  textHash,
  textKey,
  moduleTexts,
  projectTexts,
  milestoneTexts,
  withTexts,
  translationsOf,
} from "./texts.js";

// ── Compositions ──

/** A block, module part or milestone of a composition, as it is pinned. */
type Pin = {
  part: KitPart;
  moduleKey: string | null;
  versionId: string | null;
  milestone: Omit<MilestoneRow, "id"> | null;
};

/** Writes the composition: the current one superseded, the new one numbered next with its items in order. */
function storeComposition(
  sql: Sql,
  {
    project,
    topic,
    lang,
    by,
    pins,
  }: { project: ProjectRow; topic: TopicRow; lang: KitLanguage; by: string | null; pins: Pin[] },
) {
  return sql.begin(async (tx) => {
    // One composition is made at a time per project, so the numbers can't collide.
    await tx`select id from kit_projects where id = ${project.id} for update`;
    const [last] = await tx<
      { max: number | null }[]
    >`select max(number)::int as max from kit_compositions where project_id = ${project.id}`;
    await tx`update kit_compositions set status = 'superseded' where project_id = ${project.id} and status = 'current'`;
    // The course keeps the environment version it was composed with.
    const [env] = topic.labEnvironmentId
      ? await tx<
          { id: string }[]
        >`select id from lab_environment_versions where environment_id = ${topic.labEnvironmentId} order by version desc limit 1`
      : [];
    const [c] = await tx<{ id: string }[]>`
      insert into kit_compositions (project_id, number, language, runtime_version, lab_environment_version_id, created_by)
      values (${project.id}, ${(last?.max ?? 0) + 1}, ${lang}, ${topic.runtimeVersion}, ${env?.id ?? null}, ${by})
      returning id
    `;
    for (const [position, p] of pins.entries()) {
      await tx`
        insert into kit_composition_items (composition_id, position, part, module_key, block_version_id, milestone)
        values (${c!.id}, ${position}, ${p.part}, ${p.moduleKey}, ${p.versionId}, ${p.milestone ? tx.json(p.milestone as never) : null})
      `;
    }
    return c!.id;
  });
}

/** What a course is composed from: the project, its items, the author and the language asked. */
export interface CourseToCompose {
  /** The project's key. */
  key: string;
  items: z.output<typeof ComposeKitCourseRequest>["items"];
  by: string | null;
  language?: KitLanguage | undefined;
}

/** composeCourse (kits/store.ts) with its settings as one object: the composition pinned, see there. */
export async function composeCourseWith(
  sql: Sql,
  topicId: string,
  { key: projectKey, items, by, language }: CourseToCompose,
): Promise<string> {
  const topic = await topicOf(sql, topicId);
  const project = await templateOf(sql, topicId, projectKey);
  const milestones = new Map((await milestoneRows(sql, project.id)).map((m) => [m.key, m]));
  const modules = new Map((await moduleRows(sql, topicId)).map((m) => [m.key, m]));
  const blocks = new Map((await blockRows(sql, topicId)).map((b) => [b.key, b]));
  // In another language than the topic's: the translations of its blocks, and its own texts from
  // `kit_translations`, each made from the original as it is now (ADR 0248).
  const lang = language ?? topic.language;
  const translated = lang !== topic.language;
  const texts = translated
    ? await translationsOf(sql, topicId, lang)
    : new Map<string, { text: string; sourceHash: string }>();
  const missingTexts: string[] = [];
  const inLanguage = (e: TopicText): string => {
    if (!translated) return e.text;
    const t = texts.get(textKey(e));
    if (t && t.sourceHash === textHash(e.text)) return t.text;
    missingTexts.push(textKey(e));
    return e.text;
  };

  const pins: Pin[] = [];
  const missing: string[] = [];
  const pinBlock = async (
    part: KitPart,
    key: string,
    moduleKey: string | null,
    variant: KitVariant,
    language: KitLanguage,
  ) => {
    const b = blocks.get(key);
    if (!b) throw new HttpError(400, "kit_block_unknown", `no such block: ${key}`, { keys: [key] });
    const [v] = await sql<{ id: string }[]>`
      select id from kit_block_versions where block_id = ${b.id} and status = 'approved' and variant = ${variant} and language = ${language}
      order by content_version desc limit 1
    `;
    if (!v) missing.push(`${key} (${variant}, ${language})`);
    else pins.push({ part, moduleKey, versionId: v.id, milestone: null });
  };
  for (const item of items) {
    if ("milestone" in item) {
      const m = milestones.get(item.milestone);
      if (!m) throw new HttpError(400, "kit_milestone_unknown", `the project has no milestone ${item.milestone}`);
      const { id: _id, ...snapshot } = m;
      const local = withTexts(
        snapshot,
        milestoneTexts(`${project.key}/${m.key}`, m).map((e) => [e.field, inLanguage(e)] as const),
      );
      pins.push({ part: "project", moduleKey: null, versionId: null, milestone: local });
      continue;
    }
    const language = item.language ?? lang;
    const variant = item.variant ?? (language === topic.language ? "base" : "translation");
    if ("module" in item) {
      const m = modules.get(item.module);
      if (!m) throw new HttpError(400, "kit_module_unknown", `no such module: ${item.module}`);
      for (const b of m.blocks) await pinBlock(item.part, b, m.key, variant, language);
    } else await pinBlock(item.part, item.block, null, variant, language);
  }
  if (missing.length > 0)
    throw new HttpError(409, "kit_version_missing", `no approved version of ${missing.join(", ")}`, {
      blocks: missing,
    });
  if (translated) {
    // What the learner reads around the blocks: the project and the modules it uses.
    for (const e of projectTexts(project)) inLanguage(e);
    for (const key of new Set(pins.map((p) => p.moduleKey).filter((k): k is string => k !== null)))
      for (const e of moduleTexts(modules.get(key)!)) inLanguage(e);
    if (missingTexts.length > 0) {
      throw new HttpError(
        409,
        "kit_translation_missing",
        `not translated into ${lang} from the text as it is now: ${missingTexts.slice(0, 10).join(", ")}`,
        { language: lang, texts: missingTexts },
      );
    }
  }

  return storeComposition(sql, { project, topic, lang, by, pins });
}

/** A composition's items in order, each with its block version and what the block teaches. */
function compositionItems(sql: Sql, id: string) {
  return sql<
    {
      position: number;
      part: KitPart;
      moduleKey: string | null;
      milestone: MilestoneRow | null;
      versionId: string | null;
      blockKey: string | null;
      contentVersion: number | null;
      language: KitLanguage | null;
      variant: KitVariant | null;
      status: KitVersionStatus | null;
      teaches: string[];
    }[]
  >`
    select i.position, i.part, i.module_key, i.milestone, v.id as version_id, b.key as block_key, v.content_version, v.language, v.variant, v.status,
           coalesce((select array_agg(k.key order by k.key) from kit_block_competencies bc join kit_competencies k on k.id = bc.competency_id
                      where bc.block_id = b.id and bc.role = 'teaches'), '{}') as teaches
    from kit_composition_items i
    left join kit_block_versions v on v.id = i.block_version_id
    left join kit_blocks b on b.id = v.block_id
    where i.composition_id = ${id}
    order by i.position
  `;
}

/** A pinned composition as the platform area shows it. */
export async function compositionView(sql: Sql, id: string): Promise<KitCompositionView> {
  const [c] = await sql<
    {
      id: string;
      projectId: string;
      topicId: string;
      number: number;
      status: "current" | "superseded";
      language: KitLanguage;
      runtimeVersion: string | null;
      envVersionId: string | null;
      envKey: string | null;
      envVersion: number | null;
      createdAt: Date;
    }[]
  >`
    select c.id, c.project_id, p.topic_id, c.number, c.status, c.language, c.runtime_version, c.created_at,
           c.lab_environment_version_id as env_version_id, e.key as env_key, v.version as env_version
    from kit_compositions c join kit_projects p on p.id = c.project_id
    left join lab_environment_versions v on v.id = c.lab_environment_version_id
    left join lab_environments e on e.id = v.environment_id
    where c.id = ${id} and p.account_id is null
  `;
  if (!c) throw notFound("composition");
  const items = await compositionItems(sql, id);
  const covered = new Set<string>([
    ...items.flatMap((i) => i.teaches),
    ...items.flatMap((i) => i.milestone?.competencies ?? []),
  ]);
  const mandatory = (await competencyRows(sql, c.topicId)).filter((k) => k.mandatory).map((k) => k.key);
  // The modules' names and goals in the composition's language: as translated (it was refused
  // without), else as written.
  const used = new Set(items.map((i) => i.moduleKey).filter((k): k is string => k !== null));
  const texts = await translationsOf(sql, c.topicId, c.language);
  const local = (kind: TopicText["kind"], ref: string, field: string, text: string) =>
    texts.get(textKey({ kind, ref, field }))?.text ?? text;
  const modules = (await moduleRows(sql, c.topicId))
    .filter((m) => used.has(m.key))
    .map((m) => ({
      key: m.key,
      title: local("module", m.key, "title", m.title),
      goal: local("module", m.key, "goal", m.goal),
    }));
  return {
    id: c.id,
    projectId: c.projectId,
    number: c.number,
    status: c.status,
    language: c.language,
    modules,
    runtimeVersion: c.runtimeVersion,
    labEnvironment: c.envVersionId ? { versionId: c.envVersionId, key: c.envKey!, version: c.envVersion! } : null,
    items: items.map((i) => ({
      position: i.position,
      part: i.part,
      module: i.moduleKey,
      block: i.versionId
        ? {
            key: i.blockKey!,
            versionId: i.versionId,
            contentVersion: i.contentVersion!,
            language: i.language!,
            variant: i.variant!,
            status: i.status!,
          }
        : null,
      milestone: i.milestone
        ? {
            key: i.milestone.key,
            title: i.milestone.title,
            goal: i.milestone.goal,
            competencies: i.milestone.competencies,
            tests: i.milestone.tests,
            lesson: i.milestone.lesson ?? null,
          }
        : null,
    })),
    uncovered: uncovered(mandatory, covered),
    blocked: [...new Set(items.filter((i) => i.status === "blocked").map((i) => i.versionId!))],
    createdAt: c.createdAt.toISOString(),
  };
}
