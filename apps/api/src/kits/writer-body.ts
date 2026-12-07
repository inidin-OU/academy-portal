import { z } from "zod";
import { KitBlockBody, kitClaimKinds, type KitChecklist } from "@academy/contracts";
import { clip, fileName, fittedCuts, keyed, slug, type Cut } from "./fit.js";
import { joinSections, splitSections, WSection } from "./units.js";

/**
 * What the writer and the checks give back (ADR 0181, 0414, 0505): the block as the writer writes it,
 * its parts, how a repair's parts go in, the reviewer's and the other checks' answers, and the block
 * turned into its stored anatomy and back.
 */

// ── What the models give back ──
// Files and form fields as lists (not maps), which every provider's structured output can give.

export const WFile = z.object({
  name: z.string().describe("A path like index.php or src/Recipe.php"),
  content: z.string(),
});
export const WHttp = z.object({
  method: z.enum(["GET", "POST"]),
  path: z.string().describe("Starts with /"),
  form: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
});
export const WRun = {
  stdin: z.string().optional(),
  http: z.array(WHttp).optional().describe("Page requests to the project's web server, in order (PHP)"),
};
export const WTest = z.object({
  key: z.string(),
  title: z.string(),
  ...WRun,
  contains: z.array(z.string()).describe("Texts the output (or the last page) must contain"),
  excludes: z.array(z.string()).optional(),
  status: z.number().int().optional().describe("HTTP status of the last page"),
});
/** The stored limits, told to the writer up front: a text over its limit is sent back to be shortened (ADR 0505). */
export const LIMIT_2000 = "Each text at most 2,000 characters";
export const WriterBody = z.object({
  objectives: z.array(z.string().describe("At most 300 characters")),
  sections: z
    .array(WSection)
    .describe(
      "The long explanation in sections, one per section unit of the check list: the concept, why, how it differs, an analogy",
    ),
  examples: z.array(
    z.object({
      key: z.string(),
      title: z.string().describe("A short title, at most 100 characters"),
      files: z.array(WFile),
      ...WRun,
      expected: z.string().optional().describe("The exact output the text shows"),
      runtimeFrom: z.string().optional(),
    }),
  ),
  exercises: z.array(
    z.object({
      key: z.string(),
      title: z.string().describe("A short title, at most 100 characters"),
      task: z.string().describe("At most 4,000 characters: say each step briefly"),
      starter: z.array(WFile),
      solution: z.array(WFile),
      tests: z
        .array(WTest)
        .describe(
          "The automatic checks of the solution's output: at least one in a code topic, empty in a topic without code",
        ),
    }),
  ),
  mistakes: z.array(z.object({ title: z.string(), symptom: z.string(), fix: z.string() }).describe(LIMIT_2000)),
  questions: z.array(
    z.object({
      key: z.string(),
      kind: z.enum(["choice", "scenario"]),
      prompt: z.string().describe(LIMIT_2000),
      options: z.array(z.string().describe("At most 500 characters")),
      correct: z.array(z.number().int()),
      why: z.string().describe(LIMIT_2000),
    }),
  ),
  flashcards: z.array(
    z.object({ front: z.string(), back: z.string() }).describe("Front at most 500 characters, back 1,000"),
  ),
  claims: z.array(
    z.object({
      key: z.string(),
      sentence: z.string().describe("At most 600 characters"),
      kind: z.enum(kitClaimKinds),
      sourceUrl: z.string().optional(),
      unit: z.string().optional().describe("The key of the check list's unit it belongs to"),
    }),
  ),
  sources: z
    .array(z.object({ url: z.string(), title: z.string(), license: z.string() }))
    .describe("The pages you understood the topic from"),
  script: z.object({ text: z.string(), minutes: z.number().int() }).optional(),
});
export type WriterBody = z.infer<typeof WriterBody>;
/**
 * A repair gives back only the parts it changes, each part whole (a list as the whole list). The
 * whole block used to come back, and a long one ran past the model's output limit on every try.
 */
export const RepairBody = WriterBody.partial();

/** The block with the parts a repair gave back put in its place (missing or null: kept as it was). */
export function repaired(before: WriterBody, parts: z.infer<typeof RepairBody>): WriterBody {
  const changed = Object.fromEntries(
    Object.entries(parts).filter(([, value]) => value !== undefined && value !== null),
  );
  return { ...before, ...changed };
}

/**
 * Which parts a repair should give back: the ones its findings are in (each finding starts with its
 * part, e.g. "example hello: …"). A repair that rewrote nearly every part each round (a COBOL topic)
 * left the next review round nothing to look at but the whole block again (ADR 0414). Empty when a
 * finding's part can't be told: then the repair isn't held to any.
 */
export function repairScope(findings: readonly string[]): string {
  const parts = findings.map((f) => partOf(f.split(":")[0] ?? ""));
  if (!parts.length || parts.some((p) => p === null)) return "";
  const names = [...new Set(parts as BlockPart[])];
  return `\n\nThese findings are in: ${names.join(", ")}. Give back only these parts; another one only when a fix can't be right without changing it (a claim the new text no longer makes, a test for a changed solution).`;
}

/** A block's parts, as a repair gives them back. */
export type BlockPart = keyof WriterBody;
export const BLOCK_PARTS = Object.keys(WriterBody.shape) as BlockPart[];

/** The parts a repair gave back (ADR 0414). */
export const changedParts = (parts: z.infer<typeof RepairBody>): BlockPart[] =>
  BLOCK_PARTS.filter((k) => parts[k] !== undefined && parts[k] !== null);

/** Words a reviewer uses for a part, in the course's languages too; checked in this order ("exercise x solution" is an exercise). */
export const PART_WORDS: [RegExp, BlockPart][] = [
  [/exercise|übung|uebung|aufgabe|exercice|ejercicio|esercizio|harjutus/i, "exercises"],
  [/example|beispiel|exemple|ejemplo|esempio|näide|naide/i, "examples"],
  [/question|frage|quiz|pregunta|domanda|küsimus|kusimus/i, "questions"],
  [/mistake|fehler|erreur|error|errore|viga/i, "mistakes"],
  [/flashcard|karte|carte|tarjeta|scheda|kaart/i, "flashcards"],
  [/claim|aussage|affirmation|afirmación|affermazione|väide|vaide/i, "claims"],
  [/objective|lernziel|\bziel|objectif|objetivo|obiettivo|eesmärk|eesmark/i, "objectives"],
  [/script|skript|guion|guión|copione/i, "script"],
  [/source|quelle|fuente|fonte|allikas/i, "sources"],
  [/section|abschnitt|explanation|erklärung|erklaerung|explication|explicación|spiegazione|selgitus|text/i, "sections"],
];

/** The part of the block a review's finding names (e.g. "example hello", "Erklärung"); null when it can't tell. */
export function partOf(name: string): BlockPart | null {
  return PART_WORDS.find(([re]) => re.test(name))?.[1] ?? null;
}

/**
 * What counts as serious (ADR 0414), the same for the writer and the reviewer: a review that found
 * new "serious" wishes every round kept every block in repairs (a COBOL topic: 59 of 63 repairs).
 */
export const REVIEW_BAR =
  "The bar a reviewer of another provider holds the block to: serious (high) is only what is wrong (a fact, a version, code, an output, a command), what a competency needs and is missing, or what misleads a learner. More depth, another example, other wording, order or style are low.";

export const ClaimVerdicts = z.object({
  verdicts: z.array(
    z.object({
      key: z.string(),
      verdict: z.enum(["supported", "contradicted", "not_found"]),
      quote: z.string().describe("The source's words it rests on, or what it says instead"),
    }),
  ),
});
export const Consensus = z.object({ verdict: z.enum(["agrees", "differs", "unsure"]), note: z.string() });
export const SearchCheck = z.object({ verdict: z.enum(["supports", "contradicts", "unclear"]), note: z.string() });
export const SecurityFindings = z.object({
  findings: z.array(z.object({ where: z.string(), problem: z.string(), severity: z.enum(["high", "low"]) })),
});

export const files = (list: { name: string; content: string }[]) => {
  const out: Record<string, string> = {};
  for (const f of list) {
    let name = fileName(f.name);
    // Two names that became the same: the second gets a number before its ending.
    for (let n = 2; name in out; n++) name = fileName(f.name).replace(/(\.[A-Za-z0-9]+)?$/, (ext) => `-${n}${ext}`);
    out[name] = f.content;
  }
  return out;
};
export const unfiles = (record: Record<string, string>) =>
  Object.entries(record).map(([name, content]) => ({ name, content }));
export const http = (list: z.infer<typeof WHttp>[] | undefined) =>
  list?.length
    ? list.map((r) => ({
        method: r.method,
        path: r.path,
        ...(r.form?.length ? { form: Object.fromEntries(r.form.map((f) => [f.name, f.value])) } : {}),
      }))
    : undefined;
export const unhttp = (list: KitBlockBody["examples"][number]["http"]) =>
  list?.map((r) => ({
    method: r.method,
    path: r.path,
    ...(r.form ? { form: Object.entries(r.form).map(([name, value]) => ({ name, value })) } : {}),
  }));

/** The writer's block in the stored anatomy, cut to fit; throws when it doesn't fit otherwise (the job tries again). */
export const toBody = (w: WriterBody): KitBlockBody => toBodyCuts(w).body;
/** The same, with what had to be cut to fit. */
export function toBodyCuts(w: WriterBody): { body: KitBlockBody; cuts: Cut[] } {
  const test = (t: z.infer<typeof WTest>) => ({
    key: t.key,
    title: clip(t.title, 200),
    stdin: t.stdin,
    http: http(t.http),
    expect: { contains: t.contains, excludes: t.excludes ?? [], status: t.status },
  });
  return fittedCuts({
    objectives: w.objectives,
    explanation: joinSections(keyed(w.sections)),
    examples: keyed(w.examples).map((e) => ({
      key: e.key,
      title: clip(e.title, 160),
      files: files(e.files),
      stdin: e.stdin,
      http: http(e.http),
      expected: e.expected,
      runtimeFrom: e.runtimeFrom,
    })),
    exercises: keyed(w.exercises).map((e) => ({
      key: e.key,
      title: clip(e.title, 160),
      task: e.task,
      starter: files(e.starter),
      solution: files(e.solution),
      tests: keyed(e.tests).map(test),
    })),
    mistakes: w.mistakes.map((m) => ({ ...m, title: clip(m.title, 200) })),
    questions: keyed(w.questions),
    flashcards: w.flashcards,
    claims: keyed(w.claims).map((c) => ({
      key: c.key,
      sentence: c.sentence,
      kind: c.kind,
      ...(c.sourceUrl ? { sourceUrl: c.sourceUrl } : {}),
      ...(c.unit ? { unit: slug(c.unit) } : {}),
    })),
    // Read to understand, written in the platform's own words (ADR 0244).
    sources: w.sources.map((s) => ({ ...s, use: "understood" as const })),
    script: w.script,
  });
}

/** A stored body as the writer gives it, for a repair: the explanation in its sections, keyed as the check list knows them. */
export function toWriter({ explanation, ...b }: KitBlockBody, known: KitChecklist["sections"] = []): WriterBody {
  return {
    ...b,
    sections: splitSections(explanation, known),
    examples: b.examples.map((e) => ({ ...e, files: unfiles(e.files), http: unhttp(e.http) })),
    exercises: b.exercises.map((e) => ({
      ...e,
      starter: unfiles(e.starter),
      solution: unfiles(e.solution),
      tests: e.tests.map((t) => ({
        key: t.key,
        title: t.title,
        stdin: t.stdin,
        http: unhttp(t.http),
        contains: t.expect.contains,
        excludes: t.expect.excludes,
        status: t.expect.status,
      })),
    })),
    claims: b.claims.map((c) => ({
      key: c.key,
      sentence: c.sentence,
      kind: c.kind,
      sourceUrl: c.sourceUrl,
      unit: c.unit,
    })),
  };
}

/** The explanation's sections of a stored body, by key and heading, with the keys the writer gave them. */
export const sectionsOf = (body: KitBlockBody, w: WriterBody) =>
  splitSections(body.explanation, keyed(w.sections)).map(({ key, title }) => ({ key, title }));
