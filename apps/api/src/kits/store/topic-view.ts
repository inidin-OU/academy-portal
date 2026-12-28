/** The whole topic in one view, and a plan applied to it. */
import type {
  KitBlockRole,
  KitBlockView,
  KitCompetencyInput,
  KitModuleView,
  KitPlanSummary,
  KitTopicView,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { loadCatalog } from "../../labs/environments/catalog-db.js";
import { moduleOrderGaps } from "../rules.js";
import {
  topicSummary,
  updateTopic,
  labEnvironment,
  matchingEnvironment,
  topicOf,
  competencyRows,
  saveCompetencies,
} from "./topics.js";
import { blockRows, blockViews, saveBlock } from "./blocks.js";
import { saveModule, moduleRows, templateRows, projectSummary, saveProject } from "./templates.js";
import { warnIgnored } from "../../logging/ignored.js";

// ── The whole topic ──

export async function topicView(sql: Sql, id: string): Promise<KitTopicView> {
  await loadCatalog(sql); // the console's catalogue now, for the plan's steps that read it next (ADR 0493, K4c)
  const topic = await topicOf(sql, id);
  const competencies = await competencyRows(sql, id);
  const blocks = await blockViews(sql, await blockRows(sql, id));
  const modules = await moduleRows(sql, id);
  const projects = await templateRows(sql, id);

  const teaches = (b: KitBlockView) => b.competencies.filter((c) => c.role === "teaches").map((c) => c.key);
  const byKey = new Map(blocks.map((b) => [b.key, b]));
  const requires = new Map(competencies.map((c) => [c.key, c.requires]));
  const taughtBefore = new Set<string>();
  const moduleViews: KitModuleView[] = modules.map((m) => {
    const inOrder = m.blocks.map((k) => ({ key: k, teaches: teaches(byKey.get(k)!) }));
    const orderGaps = moduleOrderGaps(inOrder, requires, taughtBefore);
    for (const b of inOrder) for (const c of b.teaches) taughtBefore.add(c);
    return {
      id: m.id,
      key: m.key,
      title: m.title,
      goal: m.goal,
      blocks: m.blocks,
      finalTask: m.finalTask,
      position: m.position,
      orderGaps,
    };
  });

  return {
    ...topicSummary(topic),
    description: topic.description,
    labEnvironment: topic.labEnvironmentId
      ? await labEnvironment(sql, topic.labEnvironmentId).catch(
          warnIgnored("kits.lab-environment", "a topic's lab environment can't be read: it shows none", null),
        )
      : null,
    plan: topic.plan,
    competencyList: competencies.map((c) => ({
      ...c,
      taughtBy: blocks.filter((b) => teaches(b).includes(c.key)).map((b) => b.key),
    })),
    blockList: blocks,
    modules: moduleViews,
    projects: projects.map(projectSummary),
  };
}

/**
 * Writes a plan into the topic (ADR 0185): its competency graph, blocks with their briefs, module
 * templates in the plan's order and the project template, and the plan itself on the topic. Blocks,
 * modules and the template the plan doesn't name stay as they are.
 */
export async function applyPlan(
  sql: Sql,
  topicId: string,
  plan: {
    competencies: KitCompetencyInput[];
    modules: {
      key: string;
      title: string;
      goal: string;
      finalTask: { title: string; task: string };
      blocks: {
        key: string;
        title: string;
        minutes: number;
        brief: string;
        competencies: { key: string; role: KitBlockRole }[];
      }[];
    }[];
    project: {
      key: string;
      title: string;
      summary: string;
      spec: string;
      milestones: { key: string; title: string; goal: string; competencies: string[] }[];
    };
  },
  summary: KitPlanSummary,
): Promise<void> {
  await saveCompetencies(sql, topicId, plan.competencies);
  for (const m of plan.modules) {
    for (const b of m.blocks)
      await saveBlock(sql, topicId, b.key, {
        title: b.title,
        minutes: Math.min(60, Math.max(3, b.minutes)),
        brief: b.brief,
        competencies: b.competencies,
      });
  }
  for (const [position, m] of plan.modules.entries()) {
    await saveModule(sql, topicId, m.key, {
      title: m.title,
      goal: m.goal,
      blocks: m.blocks.map((b) => b.key),
      finalTask: { ...m.finalTask, tests: [] },
      position,
    });
  }
  await saveProject(sql, topicId, plan.project.key, {
    title: plan.project.title,
    summary: plan.project.summary,
    spec: plan.project.spec,
    milestones: plan.project.milestones.map((x) => ({ ...x, tests: [] })),
    authors: {},
  });
  await sql`update kit_topics set plan = ${sql.json(summary as never)}, updated_at = now() where id = ${topicId}`;
  // A topic without an environment takes the platform's one that is exactly the design's choice.
  const choice = summary.didactics.environment;
  if (choice) {
    const [t] = await sql<
      { labEnvironmentId: string | null }[]
    >`select lab_environment_id from kit_topics where id = ${topicId}`;
    const match = t?.labEnvironmentId ? null : await matchingEnvironment(sql, choice);
    if (match)
      await updateTopic(sql, topicId, { labEnvironmentId: match }).catch(
        warnIgnored(
          "kits.lab-environment-match",
          "the matching lab environment couldn't be set on the topic: it stays without one",
        ),
      );
  }
}
