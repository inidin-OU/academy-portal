/** Adapting texts to the language's examples and customs. */
import { z } from "zod";
import { languageName, type KitLanguage } from "@academy/contracts";
import type { JobRow } from "./factory.js";
import type { ResearchTools } from "./research.js";
import { Part } from "./translate-parts.js";

export const Adapted = z.object({
  parts: z.array(z.object({ path: z.string().describe("The text's path as given"), text: z.string() })),
});

/**
 * A language course's texts written for speakers of another language (ADR 0256): the explanations,
 * meanings and instructions in it, every piece of the language taught exactly as it is. A text the
 * model gives nothing for keeps its original and is named.
 */
export async function adaptTexts(
  t: ResearchTools,
  job: JobRow,
  texts: readonly Part[],
  opts: { target: KitLanguage; source: KitLanguage; context: string },
  taught: string,
) {
  const name = languageName(taught.slice(0, 2));
  const from = languageName(opts.source);
  const to = languageName(opts.target);
  const out = await t.ask(job, "adapt", null, {
    system: [
      `You rewrite the texts of a ${name} course for learners whose own language is ${to}. They are written in ${from} for speakers of ${from}.`,
      `Every word, sentence, dialogue line and example in ${name} stays exactly as it is, character for character. Everything else (explanations, meanings, translations of the ${name} examples, instructions, hints, why an answer is right) is written in ${to}.`,
      `Where a text compares ${name} with ${from} or names a mistake speakers of ${from} make, write it for speakers of ${to}: compare with ${to}, and the mistakes they make. Keep the same number of points and the same meaning otherwise.`,
      "Markdown, code in backticks and addresses stay as they are. Return each text with its path as given, and nothing else.",
      opts.context,
    ].join("\n"),
    prompt: texts.map((p) => `### ${p.path}\n${p.text}`).join("\n\n"),
    schema: Adapted,
  });
  const byPath = new Map(out.value.parts.filter((p) => p.text.trim()).map((p) => [p.path, p.text]));
  const broken = texts.filter((p) => !byPath.has(p.path)).map((p) => p.path);
  return {
    parts: texts.map((p) => ({ path: p.path, text: byPath.get(p.path) ?? p.text })),
    broken,
    provider: out.provider,
    model: out.model,
  };
}
