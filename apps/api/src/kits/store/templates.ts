/** Module and project templates with their milestones. */
import type { z } from "zod";
import type {
  KitAuthor,
  KitModuleView,
  KitProjectLesson,
  KitProjectPath,
  KitProjectSummary,
  KitProjectView,
  KitTest,
  SaveKitModuleRequest,
  SaveKitProjectRequest,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { projectGaps, referenceStates } from "../rules.js";
import { iso } from "./common.js";
import { topicOf, competencyIds } from "./topics.js";

// ── Module templates ──

export interface ModuleRow {
  id: string;
  key: string;
  title: string;
  goal: string;
  finalTask: KitModuleView["finalTask"];
  position: number;
  blocks: string[];
}

export async function saveModule(
  sql: Sql,
  topicId: string,
  key: string,
  body: z.output<typeof SaveKitModuleRequest>,
): Promise<void> {
  await topicOf(sql, topicId);
  if (new Set(body.blocks).size !== body.blocks.length)
    throw new HttpError(400, "validation_failed", "blocks: give each block once");
  const rows = await sql<
    { id: string; key: string }[]
  >`select id, key from kit_blocks where topic_id = ${topicId} and key = any(${body.blocks}::text[])`;
  const ids = new Map(rows.map((r) => [r.key, r.id]));
  const unknown = body.blocks.filter((b) => !ids.has(b));
  if (unknown.length > 0)
    throw new HttpError(400, "kit_block_unknown", `no such block: ${unknown.join(", ")}`, { keys: unknown });
  await sql.begin(async (tx) => {
    const [m] = await tx<{ id: string }[]>`
      insert into kit_modules (topic_id, key, title, goal, final_task, position)
      values (${topicId}, ${key}, ${body.title}, ${body.goal}, ${tx.json(body.finalTask as never)}, ${body.position})
      on conflict (topic_id, key) do update set title = excluded.title, goal = excluded.goal, final_task = excluded.final_task,
        position = excluded.position, updated_at = now()
      returning id
    `;
    await tx`delete from kit_module_blocks where module_id = ${m!.id}`;
    for (const [position, b] of body.blocks.entries())
      await tx`insert into kit_module_blocks (module_id, block_id, position) values (${m!.id}, ${ids.get(b)!}, ${position})`;
    await tx`update kit_topics set updated_at = now() where id = ${topicId}`;
  });
}

export async function moduleRows(sql: Sql, topicId: string): Promise<ModuleRow[]> {
  return sql<ModuleRow[]>`
    select m.id, m.key, m.title, m.goal, m.final_task, m.position,
           coalesce((select array_agg(b.key order by mb.position) from kit_module_blocks mb join kit_blocks b on b.id = mb.block_id where mb.module_id = m.id), '{}') as blocks
    from kit_modules m where m.topic_id = ${topicId} order by m.position, m.key
  `;
}

// ── Project templates ──

export interface ProjectRow {
  id: string;
  key: string;
  title: string;
  summary: string;
  spec: string;
  authors: { code?: KitAuthor; tests?: KitAuthor };
  path: KitProjectPath | null;
  status: "draft" | "approved";
  approvedAt: Date | null;
  updatedAt: Date;
  milestones: number;
}

export interface MilestoneRow {
  id: string;
  key: string;
  title: string;
  goal: string;
  tests: KitTest[];
  lesson: KitProjectLesson | null;
  competencies: string[];
}

export async function templateRows(sql: Sql, topicId: string, key?: string): Promise<ProjectRow[]> {
  return sql<ProjectRow[]>`
    select p.id, p.key, p.title, p.summary, p.spec, p.authors, p.path, p.status, p.approved_at, p.updated_at,
           (select count(*)::int from kit_milestones m where m.project_id = p.id) as milestones
    from kit_projects p
    where p.topic_id = ${topicId} and p.account_id is null and ${key ? sql`p.key = ${key}` : sql`true`}
    order by p.title
  `;
}

export async function milestoneRows(sql: Sql, projectId: string): Promise<MilestoneRow[]> {
  return sql<MilestoneRow[]>`
    select m.id, m.key, m.title, m.goal, m.tests, m.lesson,
           coalesce((select array_agg(c.key order by c.position) from kit_milestone_competencies mc join kit_competencies c on c.id = mc.competency_id
                      where mc.milestone_id = m.id), '{}') as competencies
    from kit_milestones m where m.project_id = ${projectId} order by m.position
  `;
}

export const projectSummary = (p: ProjectRow): KitProjectSummary => ({
  id: p.id,
  key: p.key,
  title: p.title,
  status: p.status,
  milestones: p.milestones,
  updatedAt: p.updatedAt.toISOString(),
});

export async function templateOf(sql: Sql, topicId: string, key: string): Promise<ProjectRow> {
  const [p] = await templateRows(sql, topicId, key);
  if (!p) throw notFound("project template");
  return p;
}

export async function projectView(sql: Sql, topicId: string, key: string): Promise<KitProjectView> {
  const p = await templateOf(sql, topicId, key);
  const milestones = await milestoneRows(sql, p.id);
  // Milestone n's reference state: the project after lessons 1…n (ADR 0196).
  const references = referenceStates(milestones.map((m) => m.lesson));
  const compositions = await sql<{ id: string; number: number; status: "current" | "superseded"; createdAt: Date }[]>`
    select id, number, status, created_at from kit_compositions where project_id = ${p.id} order by number desc
  `;
  return {
    ...projectSummary(p),
    summary: p.summary,
    spec: p.spec,
    authors: p.authors,
    milestoneList: milestones.map(({ key, title, goal, competencies, tests, lesson }, i) => ({
      key,
      title,
      goal,
      competencies,
      tests,
      lesson,
      reference: references[i] ?? null,
    })),
    path: p.path,
    gaps: projectGaps(milestones, p.authors),
    approvedAt: iso(p.approvedAt),
    compositions: compositions.map((c) => ({
      id: c.id,
      number: c.number,
      status: c.status,
      createdAt: c.createdAt.toISOString(),
    })),
  };
}

/** Saves a project template; a change takes back its approval. */
export async function saveProject(
  sql: Sql,
  topicId: string,
  key: string,
  body: z.output<typeof SaveKitProjectRequest>,
): Promise<void> {
  await topicOf(sql, topicId);
  const keys = body.milestones.map((m) => m.key);
  if (new Set(keys).size !== keys.length)
    throw new HttpError(400, "validation_failed", "milestones: give each key once");
  const ids = await competencyIds(
    sql,
    topicId,
    body.milestones.flatMap((m) => m.competencies),
  );
  await sql.begin(async (tx) => {
    const [existing] = await tx<
      { id: string }[]
    >`select id from kit_projects where topic_id = ${topicId} and account_id is null and key = ${key}`;
    let projectId: string;
    if (existing) {
      projectId = existing.id;
      await tx`
        update kit_projects set title = ${body.title}, summary = ${body.summary}, spec = ${body.spec}, authors = ${tx.json(body.authors as never)},
          path = coalesce(${body.path ? tx.json(body.path as never) : null}, path),
          status = 'draft', approved_by = null, approved_at = null, updated_at = now()
        where id = ${projectId}
      `;
      await tx`delete from kit_milestones where project_id = ${projectId}`;
    } else {
      const [p] = await tx<{ id: string }[]>`
        insert into kit_projects (topic_id, key, title, summary, spec, authors, path)
        values (${topicId}, ${key}, ${body.title}, ${body.summary}, ${body.spec}, ${tx.json(body.authors as never)}, ${body.path ? tx.json(body.path as never) : null})
        returning id
      `;
      projectId = p!.id;
    }
    for (const [position, m] of body.milestones.entries()) {
      const [row] = await tx<{ id: string }[]>`
        insert into kit_milestones (project_id, key, position, title, goal, tests, lesson)
        values (${projectId}, ${m.key}, ${position}, ${m.title}, ${m.goal}, ${tx.json(m.tests as never)}, ${m.lesson ? tx.json(m.lesson as never) : null})
        returning id
      `;
      for (const c of new Set(m.competencies))
        await tx`insert into kit_milestone_competencies (milestone_id, competency_id) values (${row!.id}, ${ids.get(c)!})`;
    }
    await tx`update kit_topics set updated_at = now() where id = ${topicId}`;
  });
}
