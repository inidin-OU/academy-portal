/** The parts of a text DeepL translates, and translating them. */
import { KitBlockBody, LANGUAGES, type KitLanguage } from "@academy/contracts";
import { markdownParts, type DeepL } from "../integrations/deepl.js";

/** The languages DeepL takes `formality` for (as in scripts/i18n/deepl.ts); the portal's polite form. */
const FORMALITY = new Set(["de", "fr", "es", "it", "nl", "pl", "pt"]);

// ── The parts of a text DeepL translates ──
//
// A course that teaches a language (ADR 0256) is not sent to DeepL: its texts mix the language
// taught with the explanations, and its comparisons and mistakes are those of speakers of the
// language it is explained in. A model writes the explanations anew for speakers of the other
// language and keeps every piece of the language taught as it is; another provider checks it.

/** Who turns the texts into the other language. */
export type Translator = { kind: "deepl"; deepl: DeepL; eurPerChar: number } | { kind: "model"; taught: string };

/** In a language course, the parts that are only the language taught: never rewritten. */
export const TAUGHT_ONLY = [/^flashcards\.\d+\.front$/, /^questions\.\d+\.options\.\d+$/];
export const taughtOnly = (path: string) => TAUGHT_ONLY.some((r) => r.test(path));

export type Part = { path: string; text: string };

/** The texts of a block a learner reads; code, tests, expected output and sources stay. */
export function bodyParts(b: KitBlockBody): Part[] {
  const parts: Part[] = [];
  const add = (path: string, text: string | undefined) => {
    if (text?.trim()) parts.push({ path, text });
  };
  b.objectives.forEach((t, i) => add(`objectives.${i}`, t));
  add("explanation", b.explanation);
  b.examples.forEach((e, i) => add(`examples.${i}.title`, e.title));
  b.exercises.forEach((e, i) => (add(`exercises.${i}.title`, e.title), add(`exercises.${i}.task`, e.task)));
  b.mistakes.forEach(
    (m, i) => (
      add(`mistakes.${i}.title`, m.title),
      add(`mistakes.${i}.symptom`, m.symptom),
      add(`mistakes.${i}.fix`, m.fix)
    ),
  );
  b.questions.forEach((q, i) => {
    add(`questions.${i}.prompt`, q.prompt);
    q.options.forEach((o, j) => add(`questions.${i}.options.${j}`, o));
    add(`questions.${i}.why`, q.why);
  });
  b.flashcards.forEach((f, i) => (add(`flashcards.${i}.front`, f.front), add(`flashcards.${i}.back`, f.back)));
  b.claims.forEach((c, i) => add(`claims.${i}.sentence`, c.sentence));
  if (b.script) add("script.text", b.script.text);
  return parts;
}

/** The parts sent: a language course's parts that are only the language taught stay out. */
export const partsOf = (b: KitBlockBody, taught: string | null): Part[] =>
  bodyParts(b).filter((p) => !taught || !taughtOnly(p.path));

/** A copy of `value` with the text at each path replaced (paths like `questions.2.options.1`). */
export function withParts<T>(value: T, parts: readonly Part[]): T {
  const out = structuredClone(value) as Record<string, unknown>;
  for (const { path, text } of parts) {
    const keys = path.split(".");
    let at: Record<string, unknown> = out;
    for (const k of keys.slice(0, -1)) at = at[k] as Record<string, unknown>;
    at[keys.at(-1)!] = text;
  }
  return out as T;
}

export const tagCount = (s: string) => (s.match(/<x>/g) ?? []).length;

/**
 * Sends texts to DeepL as Markdown in parts (code blocks kept, inline code and addresses protected)
 * and puts them back together. A part that comes back with its protected pieces changed keeps its
 * original and is named, so the check sees it.
 */
export async function translateTexts(
  deepl: DeepL,
  texts: readonly Part[],
  opts: { target: KitLanguage; source: KitLanguage; context: string },
): Promise<{ parts: Part[]; chars: number; broken: string[] }> {
  const split = texts.map((t) => ({ path: t.path, ...markdownParts(t.text) }));
  const all = split.flatMap((s) => s.parts);
  const chars = all.reduce((n, p) => n + p.length, 0);
  if (all.length === 0) return { parts: texts.map((t) => ({ ...t })), chars: 0, broken: [] };
  const done = await deepl.translate(all, {
    target: LANGUAGES[opts.target].deepl,
    source: opts.source.toUpperCase(),
    formality: FORMALITY.has(opts.target) ? "prefer_more" : undefined,
    context: opts.context,
    xml: true,
    quality: true,
  });
  const broken: string[] = [];
  let i = 0;
  const parts = split.map((s, n) => {
    const mine = done.slice(i, i + s.parts.length).map((d) => d.text);
    const kept = s.parts.every((p, j) => tagCount(p) === tagCount(mine[j] ?? ""));
    i += s.parts.length;
    if (!kept) broken.push(s.path);
    return { path: s.path, text: kept ? s.join(mine) : texts[n]!.text };
  });
  return { parts, chars, broken };
}
