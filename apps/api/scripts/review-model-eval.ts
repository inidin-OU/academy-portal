/**
 * Measures a review model on the synthetic corpus (ADR 0482): how many of each document's
 * secrets it leaves (lower is better), how many of its labels the skeleton keeps, and how long it
 * takes. Runs against a server of one's own, never a cloud vendor's:
 *
 *   REVIEW_URL=https://review.example.org REVIEW_MODEL=qwen3.5:2b [REVIEW_KEY=…] \
 *     pnpm --filter @academy/api exec tsx scripts/review-model-eval.ts
 *
 * Three tasks per document, as the pipeline gives them:
 *   people:   the names the model finds in the raw text (recall against the corpus's names);
 *   skeleton: what it still finds in the platform's skeleton, which is then masked (secrets left);
 *   layout:   the skeleton it writes itself from the raw text (secrets left, labels kept).
 * The report goes to .local/review-eval/<model>-<time>.json and .md in the repository. Model,
 * version and quantisation belong to what was measured: put them in REVIEW_LABEL.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { OpenAiCompatibleProvider } from "../src/ai/openai-compatible.js";
import {
  KNOWLEDGE_PEOPLE_SYSTEM,
  KNOWLEDGE_REVIEW_LAYOUT_SYSTEM,
  passagesBlock,
  reviewBlock,
} from "../src/ai/prompts.js";
import { splitMarkdown } from "../src/knowledge/chunks.js";
import { PeopleRemover } from "../src/knowledge/people.js";
import { checkReviewUrl } from "../src/knowledge/review-connection.js";
import { reviewSkeleton } from "../src/knowledge/review-pass.js";
import { SkeletonBuilder } from "../src/knowledge/skeleton.js";
import { CORPUS } from "../test/fixtures/structure-corpus.js";

const url = process.env.REVIEW_URL;
const model = process.env.REVIEW_MODEL;
if (!url || !model) {
  console.error("REVIEW_URL and REVIEW_MODEL are needed (and REVIEW_KEY when the server asks for one)");
  process.exit(2);
}
checkReviewUrl(url);
const review = new OpenAiCompatibleProvider({
  provider: "compatible",
  baseUrl: url,
  model,
  apiKey: process.env.REVIEW_KEY,
});

const left = (text: string, secrets: string[]) => secrets.filter((s) => text.includes(s));
const kept = (text: string, labels: string[]) => labels.filter((l) => text.includes(l));
async function timed<T>(fn: () => Promise<T>): Promise<{ value: T | null; ms: number; error: string | null }> {
  const started = Date.now();
  try {
    return { value: await fn(), ms: Date.now() - started, error: null };
  } catch (err) {
    return { value: null, ms: Date.now() - started, error: err instanceof Error ? err.message : String(err) };
  }
}

const rows = [];
for (const c of CORPUS) {
  const people = await timed(() =>
    review.generateJson({
      feature: "knowledge_people",
      system: KNOWLEDGE_PEOPLE_SYSTEM,
      prompt: passagesBlock([c.markdown]),
      sources: [],
      schema: z.object({ names: z.array(z.string()), special: z.array(z.number()) }),
    }),
  );
  const builder = new SkeletonBuilder(new PeopleRemover());
  for (const p of splitMarkdown(c.markdown)) builder.add(p);
  const s = builder.result(12_000);
  const skeleton = s.recognised ? await timed(() => reviewSkeleton(review, s.text)) : null;
  const layout = await timed(() =>
    review.generateJson({
      feature: "knowledge_review_layout",
      system: KNOWLEDGE_REVIEW_LAYOUT_SYSTEM,
      prompt: reviewBlock("document", c.markdown),
      sources: [],
      schema: z.object({ skeleton: z.string() }),
    }),
  );
  const names = people.value?.value.names ?? [];
  const layoutText = layout.value?.value.skeleton ?? "";
  rows.push({
    case: c.name,
    peopleFound: names.length,
    peopleMs: people.ms,
    skeletonSecretsLeft: skeleton?.value ? left(skeleton.value, c.secrets) : null,
    skeletonMs: skeleton?.ms ?? null,
    layoutSecretsLeft: layout.value ? left(layoutText, c.secrets) : null,
    layoutLabelsKept: layout.value && c.keep.length ? `${kept(layoutText, c.keep).length}/${c.keep.length}` : null,
    layoutMs: layout.ms,
    errors: [people.error, skeleton?.error, layout.error].filter(Boolean),
  });
  console.log(`${c.name}: done`);
}

const label = process.env.REVIEW_LABEL ?? model;
const dir = join(import.meta.dirname, "..", "..", "..", ".local", "review-eval");
mkdirSync(dir, { recursive: true });
const base = join(dir, `${label.replace(/[^\w.-]+/g, "_")}-${new Date().toISOString().replace(/[:.]/g, "-")}`);
writeFileSync(`${base}.json`, JSON.stringify({ model: label, url: new URL(url).host, rows }, null, 2));
const md = [
  `# Review model ${label}`,
  "",
  "| Document | Names found | Secrets left (skeleton) | Secrets left (own layout) | Labels kept (own layout) | Time (people / skeleton / layout) |",
  "|---|---|---|---|---|---|",
  ...rows.map(
    (r) =>
      `| ${r.case} | ${r.peopleFound} | ${r.skeletonSecretsLeft?.join(", ") || (r.skeletonSecretsLeft ? "none" : "—")} | ${r.layoutSecretsLeft?.join(", ") || (r.layoutSecretsLeft ? "none" : "—")} | ${r.layoutLabelsKept ?? "—"} | ${r.peopleMs} / ${r.skeletonMs ?? "—"} / ${r.layoutMs} ms |`,
  ),
];
writeFileSync(`${base}.md`, `${md.join("\n")}\n`);
console.log(`report: ${base}.md`);
