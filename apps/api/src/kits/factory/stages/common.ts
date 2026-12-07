/** What a block's stages share: the topic and block, the sources as text, the writer's instructions and brief, the research, and a body stored within its limits. */
import { labEntryFile, languageName } from "@academy/contracts";
import { frame } from "../../../ai/material.js";
import { HttpError } from "../../../errors.js";
import { cutsText, SHORTEN } from "../../fit.js";
import { labWritingHint } from "../../lab-hints.js";
import { languageWriterSystem, teachesLanguage } from "../../language.js";
import { sourceRule } from "../../paths.js";
import { research, researchNeeds, researchText } from "../../research.js";
import { topicView } from "../../store.js";
import {
  type BlockPart,
  changedParts,
  RepairBody,
  repaired,
  REVIEW_BAR,
  toBodyCuts,
  WriterBody,
} from "../../writer-body.js";
import type { FactoryHost } from "../host.js";
import type { Ctx, JobRow } from "../types.js";

export async function context(f: FactoryHost, job: JobRow) {
  const topic = await topicView(f.deps.sql, job.topicId);
  const block = topic.blockList.find((b) => b.key === job.blockKey);
  // A person's words on the step sent back, for the writer.
  if (!block) throw new HttpError(404, "not_found", "block not found");
  const byKey = new Map(topic.competencyList.map((c) => [c.key, c]));
  const competencies = block.competencies.map((c) => ({ role: c.role, ...byKey.get(c.key)! }));
  const prior = [...new Set(competencies.flatMap((c) => c.requires))]
    .filter((k) => !block.competencies.some((c) => c.key === k))
    .map((k) => byKey.get(k)!);
  return { topic, block, competencies, prior, language: languageName(topic.language) };
}

export function sourcesText(job: JobRow): string {
  const read = Object.entries(job.state.sources ?? {}).filter(
    (e): e is [string, { title: string | null; text: string }] => e[1] !== null,
  );
  const own = new Set(job.state.own ?? []);
  return read
    .map(([url, s]) => frame("source", { url, title: s.title ?? "", own: own.has(url) ? "yes" : null }, s.text))
    .join("\n\n");
}

export function writerSystem(ctx: Ctx): string {
  const { topic } = ctx;
  if (teachesLanguage(topic)) return languageWriterSystem(topic, ctx.language);
  return [
    `You write one teaching block of a course on ${topic.title}${topic.runtimeVersion ? ` for version ${topic.runtimeVersion}` : ""}, in ${ctx.language}.`,
    "A block teaches its competencies so that a beginner can do what each one's observable statement says, and practises them until the proof is within reach. Write at training level: a full, careful explanation (concept, why, how it differs from what the learner knows, an analogy), not a summary.",
    topic.labLanguage
      ? `Every example and exercise is a complete ${topic.labLanguage} project that runs as given in an isolated sandbox without network: files with paths (the entry file is ${labEntryFile[topic.labLanguage]}), optional standard input, or for web projects page requests to the built-in web server. Give the exact output each example prints; exercises have a starting point, a solution and tests that check the output. ${labWritingHint(topic.labLanguage)}`.trimEnd()
      : "This topic has no code: examples are worked cases, exercises are tasks with a model answer; leave files empty.",
    "Every checkable statement about versions, function behaviour, defaults, security rules or law also goes into claims, with the page of the official documentation it rests on. Use the given sources where they cover it; never make up an address.",
    "Sources lists the pages you understood the topic from, with the licence of each (e.g. CC BY 3.0 for the PHP manual).",
    sourceRule(topic.workPath),
    "Questions check understanding and application, with the right options and why. Mistakes are the ones beginners really make, with the real error message where there is one.",
    REVIEW_BAR,
  ].join("\n\n");
}

export function blockBrief(ctx: Ctx, notes?: string): string {
  const { block, competencies, prior } = ctx;
  return [
    `Block: ${block.title} (about ${block.minutes} minutes).`,
    block.brief ? `From the course design:\n${block.brief}` : "",
    "Competencies of this block:",
    ...competencies.map((c) => `- [${c.role}] ${c.title} (${c.level}): ${c.observable}. Proof: ${c.evidence}`),
    prior.length
      ? `The learner can already: ${prior.map((p) => `${p.title}: ${p.observable}`).join("; ")}.`
      : "The learner starts from nothing in this topic.",
    notes ? `What the content team wants: ${notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The research agent's answers for a writing step, its pages kept for the claims check. */
export async function lookUp(
  f: FactoryHost,
  job: JobRow,
  step: string,
  situation: string,
  language: string,
): Promise<string> {
  const needs = await researchNeeds(f.tools, job, step, situation);
  if (!needs.length) return "";
  const answers = await research(f.tools, job, job.stage ?? "write", needs, language);
  job.state.sources ??= {};
  for (const a of answers) for (const [url, page] of Object.entries(a.pages)) job.state.sources[url] ??= page;
  job.state.output = {
    research: answers.map((a) => ({ question: a.question, answer: a.answer, sources: a.sources.map((s) => s.url) })),
  };
  return `\n\n${researchText(answers)}`;
}

/** The pages the job read, as the stable part of its writing and repairing calls (ADR 0414). */
export function documentationOf(job: JobRow): string | undefined {
  const sources = sourcesText(job);
  return sources ? `Official documentation:\n${sources}` : undefined;
}

/**
 * The block as stored (ADR 0505): parts over their limits go back to the writer once to be said more
 * briefly, instead of being cut mid-sentence where no repair could mend them; what is still too long
 * after that is cut, with a note.
 */
export async function stored(
  f: FactoryHost,
  job: JobRow,
  part: { stage: string; ctx: Ctx; w: WriterBody; documentation?: string | undefined },
) {
  const { stage, ctx, w, documentation } = part;
  const first = toBodyCuts(w);
  if (!first.cuts.length) return { body: first.body, shortened: [] as BlockPart[] };
  await f.note(
    job,
    stage,
    `over the limits, sent back to be shortened:
${cutsText(first.cuts)}`,
  );
  const out = await f.ask(job, "repair", null, {
    system: `${writerSystem(ctx)}

${SHORTEN}`,
    ...(documentation ? { stable: documentation } : {}),
    prompt: `${blockBrief(ctx)}

Over their limits:
${cutsText(first.cuts)}

The block:
${JSON.stringify(w)}`,
    schema: RepairBody,
  });
  const again = toBodyCuts(repaired(w, out.value));
  if (again.cuts.length)
    await f.note(
      job,
      stage,
      `still too long, cut to fit:
${cutsText(again.cuts)}`,
    );
  return { body: again.body, shortened: changedParts(out.value) };
}
