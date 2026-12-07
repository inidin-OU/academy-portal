/** What every step reads: the head of the prompt, the given material, the research, and where a problem is to be fixed. */
import { createHash } from "node:crypto";
import { languageName } from "@academy/contracts";
import { HttpError } from "../../errors.js";
import type { JobRow } from "../factory.js";
import { givenMaterial } from "../given.js";
import { jobDay, research, researchNeeds, researchText, type ResearchAnswer, type ResearchTools } from "../research.js";
import { topicView } from "../store.js";
import { languagePlanContext } from "../language.js";
import { PlanStage, Design } from "./design.js";
import { environmentLabel } from "./rules.js";

export async function context(t: ResearchTools, job: JobRow) {
  const topic = await topicView(t.sql, job.topicId);
  const brief = job.state.brief;
  if (!brief) throw new HttpError(409, "kit_plan_without_brief", "the plan has no goal and audience");
  const head = [
    `Topic: ${topic.title}${topic.runtimeVersion ? ` (version ${topic.runtimeVersion})` : ""}${topic.labLanguage ? `, practised in ${topic.labLanguage}` : ""}.`,
    `Goal: ${brief.goal}`,
    `Audience: ${brief.audience}`,
    `Target level: ${brief.targetLevel}. Learning time: ${brief.hours} hours, practice included.`,
    `Course language: ${languageName(topic.language)}; write every text of the design in it.`,
    languagePlanContext(topic),
    job.state.notes ? `What the content team wants: ${job.state.notes}` : "",
    `Today is ${await jobDay(t.sql, job)}.`,
    job.state.understanding ? `What is asked, understood (step 0):\n${JSON.stringify(job.state.understanding)}` : "",
    // What a person gave the course to be built from (ADR 0230): its outline in every step.
    await givenMaterial(t, job, topic.language),
  ]
    .filter(Boolean)
    .join("\n");
  return { topic, brief, head };
}

/** The given material's words for step 0, after the outline the head already has. */
export async function givenText(t: ResearchTools, job: JobRow, language: string): Promise<string> {
  const material = await givenMaterial(t, job, language, true);
  const at = material.indexOf("<material");
  return at < 0 ? "" : `\n\nThe given material, as far as it fits:\n${material.slice(at)}`;
}

/** Asks the research agent what this step needs to know, and hands its answers to the step. */
export async function lookUp(
  t: ResearchTools,
  job: JobRow,
  { stage, step, situation, language }: { stage: PlanStage; step: string; situation: string; language: string },
): Promise<{ text: string; answers: ResearchAnswer[] }> {
  const needs = await researchNeeds(t, job, step, situation);
  if (!needs.length) return { text: "", answers: [] };
  const answers = await research(t, job, stage, needs, language);
  return { text: `\n\n${researchText(answers)}`, answers };
}

/** What a person said when sending the step back, for the step that runs again. */
export const said = (job: JobRow, what: string) =>
  job.state.feedback
    ? `\n\nA person reviewed the ${what} and sent it back with: ${job.state.feedback}\nDo exactly that, and keep what they didn't ask to change.`
    : "";

export const sizing = (hours: number) =>
  [
    `Size: the blocks add up to about ${hours * 60} minutes (within a tenth either way), practice included.`,
    "A block is one coherent lesson of 10 to 30 minutes; a module is a section of 4 to 12 blocks ending in a task that applies it; a course of this size has the modules it needs to reach every objective, not fewer.",
    "The competencies are observable ('implements a parameterised query and handles its errors', not 'knows PDO'), each with its proof and the competencies it requires; a block teaches only what earlier blocks prepared.",
    "The outline of each block lists its headings and points in order, deep enough that an author can write the lesson from it without guessing.",
    "The project grows with the course: each milestone belongs to a module and brings in that module's competencies.",
  ].join("\n");

export const clampScore = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

export const hash = (...parts: unknown[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);

/** The course's frame as the pieces read it: objectives, the graph, the modules in outline, the project, the exam and the lab. */
export function frameText(d: Design): string {
  const s = d.structure;
  return [
    `Objectives and assessment:\n${JSON.stringify(d.objectives)}`,
    `Competency graph:\n${s.competencies.map((c) => `- ${c.key}: ${c.title} (${c.level}${c.mandatory ? ", mandatory" : ""}; serves ${c.objective}${c.requires.length ? `; requires ${c.requires.join(", ")}` : ""})`).join("\n")}`,
    `Modules in order:\n${s.modules.map((m, i) => `${i + 1}. ${m.key}: ${m.title}: ${m.goal} [${m.blocks.map((b) => `${b.key} "${b.title}" ${b.minutes} min`).join("; ")}]`).join("\n")}`,
    `Project: ${s.project.title}: ${s.project.summary} Spec: ${s.project.spec}\nMilestones:\n${s.project.milestones.map((x) => `- ${x.key} (module ${x.module}): ${x.title}: ${x.goal}`).join("\n")}`,
    `Final exam: ${JSON.stringify(d.didactics.finalExam)}`,
    `Lab environment: ${environmentLabel(d.didactics.environment) ?? "none"}`,
    d.didactics.localEnvironment
      ? `The learner's own environment (Docker Compose): ${d.didactics.localEnvironment.services.map((x) => `${x.name} (${x.image})`).join(", ")}; set up in ${d.didactics.localEnvironment.setupBlock}; because the lab can't: ${d.didactics.localEnvironment.labCannot}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** One module in full: its blocks with outlines, their didactic design, its closing check and its milestones. */
export function moduleDetail(d: Design, key: string) {
  const m = d.structure.modules.find((x) => x.key === key)!;
  const keys = new Set(m.blocks.map((b) => b.key));
  return {
    module: m,
    didactics: d.didactics.blocks.filter((b) => keys.has(b.key)),
    assessment: d.didactics.modules.find((x) => x.key === key) ?? null,
    milestones: d.structure.project.milestones
      .filter((x) => x.module === key)
      .map((x) => ({ ...x, checks: d.didactics.milestones.find((y) => y.key === x.key) ?? null })),
  };
}

/** Where a rule's problem is to be fixed: the module of the block, module or milestone it names, else the frame ("course"). */
export function locateProblems(d: Design, problems: string[]): Map<string, string[]> {
  const ofBlock = new Map(d.structure.modules.flatMap((m) => m.blocks.map((b) => [b.key, m.key] as const)));
  const ofMilestone = new Map(d.structure.project.milestones.map((x) => [x.key, x.module]));
  const modules = new Set(d.structure.modules.map((m) => m.key));
  const out = new Map<string, string[]>();
  const add = (scope: string, p: string) => out.set(scope, [...(out.get(scope) ?? []), p]);
  for (const p of problems) {
    const missing = /^no didactic design for \d+ block\(s\): (.+)$/.exec(p);
    if (missing) {
      for (const k of missing[1]!.split(", ")) add(ofBlock.get(k) ?? "course", `block ${k} has no didactic design`);
      continue;
    }
    const named = /^(block|module|milestone) ([^\s:,]+)/.exec(p);
    const scope = !named
      ? undefined
      : named[1] === "block"
        ? ofBlock.get(named[2]!)
        : named[1] === "milestone"
          ? ofMilestone.get(named[2]!)
          : named[2];
    add(scope && modules.has(scope) ? scope : "course", p);
  }
  return out;
}

/** What a stage reads: the tools, the job, the topic and its brief, the prompt's head. */
export interface StageContext {
  t: ResearchTools;
  job: JobRow;
  stage: PlanStage;
  topic: Awaited<ReturnType<typeof context>>["topic"];
  brief: Awaited<ReturnType<typeof context>>["brief"];
  head: string;
  st: JobRow["state"];
  language: string;
}
