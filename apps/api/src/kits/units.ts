import { z } from "zod";
import {
  KitChecklist,
  kitUnitKinds,
  type KitAuthor,
  type KitBlockBody,
  type KitCheckResult,
  type KitChecklistUnit,
} from "@academy/contracts";
import { clip, keyed, slug } from "./fit.js";
import type { Finding } from "./repair-rounds.js";

/**
 * A block's units and its check list (ADR 0505 part 2). Before a block is written, the writer's model
 * lists the units it will deliver: the sections of the explanation, the examples, the exercises (task,
 * starting point, solution and tests as one), the questions, and the media it needs, each with its key,
 * task, proofs and acceptance criteria. The block is written to that list, and after writing and after
 * every repair the code compares what came with what was listed: a missing unit goes to a repair, a
 * media unit to a person.
 */

/** The explanation as the writer gives it: sections with keys, joined into one Markdown text with a heading each. */
export const WSection = z.object({
  key: z.string().describe("The key the check list gives this section"),
  title: z.string().describe("The section's heading, at most 200 characters"),
  text: z
    .string()
    .describe(
      "The section's text in Markdown, without its heading: ### sub-headings, **bold**, *italic*, lists, > quotes, `code`, code blocks and tables; no # or ## heading and no HTML",
    ),
});
export type WSection = z.infer<typeof WSection>;

/** The sections as one text: each with its heading (`## title`), a section without a title (an opening) without one. */
export function joinSections(sections: readonly WSection[]): string {
  return sections
    .map((s) => (s.title.trim() ? `## ${s.title.trim()}\n\n${s.text.trim()}` : s.text.trim()))
    .filter(Boolean)
    .join("\n\n");
}

/**
 * The explanation split at its `## ` headings (not inside fenced code), each section with its key: the
 * known one of the same heading (the check list's), else the known one at its place, else s1, s2 ….
 * Text before the first heading is a section without a title.
 */
export function splitSections(explanation: string, known: readonly { key: string; title: string }[] = []): WSection[] {
  const parts: { title: string; lines: string[] }[] = [];
  let fence: string | null = null;
  for (const line of explanation.split("\n")) {
    const mark = /^\s*(```|~~~)/.exec(line)?.[1];
    if (mark) fence = fence === mark ? null : (fence ?? mark);
    const heading = fence === null && !mark ? /^## (.+)$/.exec(line) : null;
    if (heading) parts.push({ title: heading[1]!.trim(), lines: [] });
    else if (parts.length) parts.at(-1)!.lines.push(line);
    else parts.push({ title: "", lines: [line] });
  }
  const used = new Set<string>();
  const sections = parts
    .map((p) => ({ title: p.title, text: p.lines.join("\n").trim() }))
    .filter((p) => p.title || p.text);
  return sections.map((p, i) => {
    const byTitle = known.find((k) => !used.has(k.key) && k.title === p.title);
    // At its place only as the same sort of section (with a heading or without): a heading the repair reworded keeps its key.
    const place = known[i];
    const atPlace = place && !used.has(place.key) && !place.title === !p.title ? place : undefined;
    const key = (byTitle ?? atPlace)?.key ?? `s${i + 1}`;
    used.add(key);
    return { key, title: p.title, text: p.text };
  });
}

/** What the writer's model gives as the check list. */
export const ChecklistOut = z.object({
  units: z.array(
    z.object({
      key: z.string().describe("A short key in lower case with hyphens, e.g. setup-vscode; unique in the block"),
      kind: z.enum(kitUnitKinds),
      title: z.string(),
      task: z.string().describe("What this unit must do for the learner, at most 1,000 characters"),
      proofs: z
        .array(z.string())
        .describe("What must be shown for it: the output it prints, a source for a version, a screenshot of …"),
      criteria: z.array(z.string()).describe("How a checker sees it is done; each one checkable on its own"),
      competencies: z.array(z.string()).describe("Keys of the competencies it serves"),
      dependsOn: z.array(z.string()).describe("Keys of units it uses, e.g. an exercise that uses an example's file"),
    }),
  ),
  whole: z
    .array(z.string())
    .describe("Checks of the block as a whole: every competency covered; explanation, examples and exercises fit"),
});

/** What the writer's model is asked for when it makes the check list. */
export const CHECKLIST_TASK = [
  "Before the block is written, make its check list: every unit the block will deliver, in the order a learner meets them.",
  "Units are: section (one part of the explanation under its own heading), example, exercise (its task, starting point, solution and tests as one unit), question, and media (a screenshot or diagram the text needs; a person delivers it).",
  "Give each unit a key, what it must do, what has to be shown for it, and acceptance criteria a checker can test one by one: a version with a dated source, an output the code prints, a file the solution has.",
  "Every competency of the block is served by at least one unit; an exercise names the examples whose files it uses. Add the checks of the block as a whole.",
].join(" ");

/** The check list as stored: keys as the block's items get them, texts cut to their limits. */
export function toChecklist(out: z.infer<typeof ChecklistOut>, by: KitAuthor | null): KitChecklist {
  const units = keyed(out.units).map((u) => ({
    key: u.key,
    kind: u.kind,
    title: clip(u.title || u.key, 200),
    task: clip(u.task || u.title || u.key, 1000),
    proofs: u.proofs
      .filter((x) => x.trim())
      .map((x) => clip(x, 300))
      .slice(0, 8),
    criteria: (u.criteria.filter((x) => x.trim()).length ? u.criteria : [u.task || u.title || u.key])
      .filter((x) => x.trim())
      .map((x) => clip(x, 300))
      .slice(0, 8),
    competencies: [...new Set(u.competencies.map(slug))].slice(0, 12),
    dependsOn: [...new Set(u.dependsOn.map(slug))].slice(0, 10),
  }));
  return KitChecklist.parse({
    units: units.slice(0, 60),
    whole: out.whole
      .filter((x) => x.trim())
      .map((x) => clip(x, 300))
      .slice(0, 10),
    sections: [],
    by,
  });
}

/** What every unit of a kind is held to when nothing more is known (a block written before ADR 0505). */
const USUAL: Record<KitChecklistUnit["kind"], string> = {
  section: "Correct, at training level, and right for the block's competencies and the learner's prior knowledge.",
  example: "Runs as given and prints the output its text shows.",
  exercise:
    "Task, starting point, solution and tests fit together; the solution passes its tests, the starting point doesn't.",
  question: "Exactly the marked options are right, and the reason says why.",
  media: "Shows what the text says it shows.",
};

/** A check list taken from a block written without one (no model): every unit it has, held to its kind's usual criteria. */
export function derivedChecklist(
  body: KitBlockBody,
  known: readonly { key: string; title: string }[] = [],
): KitChecklist {
  const sections = splitSections(body.explanation, known);
  const unit = (kind: KitChecklistUnit["kind"], key: string, title: string) => ({
    key,
    kind,
    title: clip(title || key, 200),
    task: clip(title || key, 1000),
    criteria: [USUAL[kind]],
  });
  return KitChecklist.parse({
    units: [
      ...sections.map((s) => unit("section", s.key, s.title || "Opening")),
      ...body.examples.map((e) => unit("example", e.key, e.title)),
      ...body.exercises.map((e) => unit("exercise", e.key, e.title)),
      ...body.questions.map((q) => unit("question", q.key, q.prompt)),
    ].slice(0, 60),
    sections: sections.map(({ key, title }) => ({ key, title })),
    by: null,
  });
}

/** The units a block delivers, by kind and key. */
export function deliveredUnits(body: KitBlockBody, checklist: KitChecklist): Set<string> {
  return new Set([
    ...splitSections(body.explanation, checklist.sections).map((s) => `section:${s.key}`),
    ...body.examples.map((e) => `example:${e.key}`),
    ...body.exercises.map((e) => `exercise:${e.key}`),
    ...body.questions.map((q) => `question:${q.key}`),
  ]);
}

/**
 * The block against its check list: per unit delivered or missing, a media unit always for a person.
 * Passed when no unit the writer can deliver is missing; the findings go to a repair.
 */
export function compareUnits(body: KitBlockBody, checklist: KitChecklist) {
  const delivered = deliveredUnits(body, checklist);
  const results: KitCheckResult[] = [];
  const findings: Finding[] = [];
  const media: string[] = [];
  for (const u of checklist.units) {
    if (u.kind === "media") {
      media.push(u.title);
      results.push({ key: u.key, passed: false, note: `for a person: ${u.title} (${u.task})`.slice(0, 600) });
      continue;
    }
    const there = delivered.has(`${u.kind}:${u.key}`);
    results.push({ key: u.key, passed: there, ...(there ? {} : { note: `missing: ${u.kind} ${u.title}` }) });
    if (!there)
      findings.push({
        unit: u.key,
        text: `${u.kind} ${u.key}: missing from the block. Give it with this key. Task: ${u.task} Criteria: ${u.criteria.join("; ")}`,
      });
  }
  return { passed: findings.length === 0, results, findings, media };
}

/** The check list as the writer reads it, for writing and for repairs. */
export const checklistText = (c: KitChecklist): string =>
  [
    "The check list (write exactly these units, with these keys; a media unit is described in the text where it belongs, a person adds the picture):",
    ...c.units.map(
      (u) =>
        `- ${u.kind} ${u.key}: ${u.title}. Task: ${u.task}${u.proofs.length ? ` Proofs: ${u.proofs.join("; ")}.` : ""} Criteria: ${u.criteria.join("; ")}${u.dependsOn.length ? ` Uses: ${u.dependsOn.join(", ")}.` : ""}`,
    ),
    ...(c.whole.length ? ["The block as a whole:", ...c.whole.map((w) => `- ${w}`)] : []),
  ].join("\n");
