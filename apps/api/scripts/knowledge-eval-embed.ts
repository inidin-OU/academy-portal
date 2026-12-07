/**
 * Makes the embeddings fixture of the knowledge evaluation ONCE (ADR 0561; docs/testing/knowledge-evaluation.md):
 * every passage of the retrieve cases' documents, cut as the intake cuts them, and every question, embedded
 * with the model production uses, kept as a fixture the evaluation imports on each run. Run by a person,
 * never in CI: it sends the cases' texts to the embeddings provider.
 *
 *   pnpm --filter @academy/api eval:knowledge:embed --set all --dry-run      (what would be sent; sends nothing)
 *   pnpm --filter @academy/api eval:knowledge:embed --set all --key-file <path>
 *   pnpm --filter @academy/api eval:knowledge:embed --holdout <path to set B> --key-file <path>
 *        (set B's fixture goes next to its file, never into the repository; only counts are printed)
 *   … --url <embeddings server> --model <model>   (default: OpenAI text-embedding-3-small, the product's default)
 *
 * The key: from --key-file (a file outside the repository, e.g. .local/eval-embeddings.key) or
 * EVAL_EMBEDDINGS_API_KEY; an own server may need none. It is never printed and never written anywhere.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { embeddingsVendor } from "../src/ai/connections.js";
import { EmbeddingsClient } from "../src/integrations/embeddings.js";
import { ProviderError } from "../src/integrations/http.js";
import { loadSet, SetFormatError, type LoadedSet, type RetrieveEvalCase } from "../src/eval/sets.js";
import {
  buildFixture,
  describeTexts,
  FIXTURE_DEFAULT,
  fixtureBytes,
  FixtureError,
  fixturePath,
  holdoutFixturePath,
  retrieveTexts,
} from "../src/eval/vectors.js";
import { PARSER_FILES, sourceVersion } from "../src/eval/versions.js";

const SETS = join(import.meta.dirname, "..", "eval");
const { values: args } = parseArgs({
  options: {
    set: { type: "string" },
    holdout: { type: "string" },
    out: { type: "string" },
    url: { type: "string", default: FIXTURE_DEFAULT.url },
    model: { type: "string", default: FIXTURE_DEFAULT.model },
    "key-file": { type: "string" },
    "dry-run": { type: "boolean", default: false },
  },
});

function stop(code: string, detail = ""): never {
  console.error(`!! ${code}${detail ? `: ${detail}` : ""}`);
  process.exit(2);
}

function sets(): { name: string; loaded: LoadedSet; out: string; holdout: boolean }[] {
  if (!!args.set === !!args.holdout) stop("set_needed", "give --set development|regression|all or --holdout <path>");
  try {
    if (args.holdout)
      return [
        {
          name: "holdout",
          loaded: loadSet(args.holdout, "holdout"),
          out: args.out ?? holdoutFixturePath(args.holdout, args.model),
          holdout: true,
        },
      ];
    const names = args.set === "all" ? ["development", "regression"] : [args.set ?? ""];
    if (names.some((n) => n !== "development" && n !== "regression"))
      stop("set_unknown", "development, regression or all");
    return names.map((name) => ({
      name,
      loaded: loadSet(join(SETS, `${name}.json`), name as "development" | "regression"),
      out: args.out && names.length === 1 ? args.out : fixturePath(name, args.model),
      holdout: false,
    }));
  } catch (err) {
    if (err instanceof SetFormatError) stop("set_invalid", err.paths.join(", "));
    stop("set_unreadable", (err as { code?: string }).code ?? "");
  }
}

function key(): string | undefined {
  if (args["key-file"]) {
    let text = "";
    try {
      text = readFileSync(args["key-file"], "utf8").trim();
    } catch {
      stop("key_unreadable", "the key file cannot be read");
    }
    return text || stop("key_empty", "the key file is empty");
  }
  return process.env.EVAL_EMBEDDINGS_API_KEY?.trim() || undefined;
}

const chosen = sets();
const vendor = embeddingsVendor(args.url);
console.log(`model: ${vendor}/${args.model} at ${new URL(args.url).host}`);
const work = chosen.map((s) => {
  const cases = s.loaded.set.cases.filter((c): c is RetrieveEvalCase => c.stage === "retrieve");
  const texts = retrieveTexts(cases);
  for (const line of describeTexts(s.name, cases, texts, s.holdout)) console.log(line);
  return { ...s, texts };
});
if (args["dry-run"]) {
  console.log("dry run: nothing sent, nothing written");
  process.exit(0);
}
const apiKey = key();
if (!apiKey && vendor !== "compatible") stop("key_needed", "--key-file <path> or EVAL_EMBEDDINGS_API_KEY");
const client = new EmbeddingsClient({ url: args.url, apiKey, model: args.model, timeoutMs: 120_000 });
let tokens = 0;
for (const w of work) {
  if (!w.texts.queries.length) {
    console.log(`${w.name}: no retrieve case, no fixture`);
    continue;
  }
  try {
    const fixture = await buildFixture({
      set: w.name,
      texts: w.texts,
      vendor,
      model: args.model,
      parser: sourceVersion("r", PARSER_FILES),
      createdAt: new Date().toISOString(),
      embed: async (texts) => {
        const got = await client.embed(texts);
        tokens += got.tokens;
        return got.vectors;
      },
    });
    const bytes = fixtureBytes(fixture);
    mkdirSync(dirname(w.out), { recursive: true });
    writeFileSync(w.out, bytes);
    console.log(
      `${w.name}: ${Object.keys(fixture.passages).length + Object.keys(fixture.queries).length} vectors of ${fixture.dims} dimensions, ${Math.round(bytes.length / 1024)} KB${w.holdout ? "" : ` → ${w.out}`}`,
    );
  } catch (err) {
    // Only a code or the status: a provider's message may quote what was sent.
    if (err instanceof FixtureError) stop(err.code);
    stop(
      "embeddings_failed",
      err instanceof ProviderError ? `status ${err.status}` : "the server could not be reached",
    );
  }
}
console.log(`tokens: ${tokens}`);
