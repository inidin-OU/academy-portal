import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { languageName } from "@academy/contracts";

/**
 * The sense check (ADR 0240): a model reads each translation against its English text and where it
 * stands, and says whether the meaning, the polite form, the fixed names and the marked parts hold.
 * It suggests a better wording, but DeepL stays the translator: a flagged text goes to DeepL again
 * with the problem as an instruction, and what is still flagged after that is in the report.
 */
export interface ReviewItem {
  key: string;
  english: string;
  translation: string;
}

const Verdicts = z.object({
  items: z.array(
    z.object({
      key: z.string(),
      ok: z.boolean(),
      problem: z.string().nullable(),
      suggestion: z.string().nullable(),
    }),
  ),
});
export type Verdict = z.infer<typeof Verdicts>["items"][number];

const MODEL = "claude-opus-5-5";

export class Reviewer {
  private readonly client: Anthropic;
  /** Tokens used, for the report. */
  input = 0;
  output = 0;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey });
  }

  async review(locale: string, context: string, items: ReviewItem[]): Promise<Verdict[]> {
    const language = languageName(locale);
    const stream = this.client.beta.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "medium", format: betaZodOutputFormat(Verdicts) },
      system: [
        `You check ${language} translations of the user interface of an online learning portal for learners and organisations.`,
        `For each item, compare the ${language} text with the English one, as a native ${language} speaker who reads it on the page described.`,
        "It is ok when: it says what the English means in this place (not a word-by-word rendering), reads naturally, uses the polite/formal form of address consistently, keeps every {placeholder} and every marked part like <em>…</em> or <terms>…</terms> around the right words, and keeps product names (Academy, Premium, Pro, Creative Space …) as they are.",
        "When it is not ok, name the problem in one short English sentence and give a corrected text in the same format (placeholders and tags kept). Keep ok translations ok: style preferences are not problems.",
      ].join("\n"),
      messages: [{ role: "user", content: `Where these texts stand: ${context}\n\n${JSON.stringify(items)}` }],
    });
    const response = await stream.finalMessage();
    this.input += response.usage.input_tokens;
    this.output += response.usage.output_tokens;
    if (response.stop_reason === "refusal")
      throw new Error(`review refused (${response.stop_details?.category ?? "no category"})`);
    const parsed = Verdicts.safeParse(response.parsed_output);
    if (!parsed.success) throw new Error(`review output did not match the schema (stop: ${response.stop_reason})`);
    return parsed.data.items;
  }
}
