import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { z } from "zod";
import { redact } from "../ai/gateway.js";
import { stripInvisible } from "../ai/material.js";
import { EMBED_PASSAGE_CHARS } from "../knowledge/embed.js";
import { MarkdownSplitter, textLines } from "../knowledge/markdown-stream.js";
import { EMBED_QUERY_CHARS } from "../knowledge/search.js";
import type { EvalSet, RetrieveEvalCase } from "./sets.js";

/**
 * Vector search in the knowledge evaluation (ADR 0561): the retrieve stage searches as the knowledge
 * assistant does, full text and vectors fused, with vectors made once by the embeddings model and kept
 * as a fixture. A run imports them and calls no provider. Each vector is keyed by the SHA-256 of the
 * exact text that was embedded, so a changed document, question or cutting into passages finds no
 * vector, and the run says so and searches on full text, never silently.
 */

/** The model a fixture is made with when nothing else is named: the product's own default (embeddings.ts). */
export const FIXTURE_DEFAULT = { url: "https://api.openai.com", model: "text-embedding-3-small" } as const;

/** Where the fixtures of the sets in the repository are. */
export const VECTOR_DIR = join(import.meta.dirname, "..", "..", "eval", "vectors");

export const textKey = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/**
 * The texts the embeddings worker sends for a document's passages (knowledge/embed.ts): cut as the
 * intake stores it (passage-store.ts: each line without invisible characters, through the splitter),
 * heading and text, only passages that get a vector.
 */
export function passageInputs(markdown: string): string[] {
  const splitter = new MarkdownSplitter();
  const passages = [];
  for (const { line } of textLines(markdown)) {
    splitter.push(stripInvisible(line));
    passages.push(...splitter.drain());
  }
  passages.push(...splitter.end());
  return passages.filter((p) => p.vector !== false).map((p) => passageInput(p.heading, p.text));
}

/** One passage's text as the embeddings worker sends it. */
export const passageInput = (heading: string, text: string) => `${heading}\n${text}`.slice(0, EMBED_PASSAGE_CHARS);

/** A question's text as `embedQuery` sends it. */
export const queryInput = (query: string) => redact(query).slice(0, EMBED_QUERY_CHARS);

/** The retrieve cases' texts to embed, each once, in a fixed order. */
export function retrieveTexts(cases: readonly RetrieveEvalCase[]): { passages: string[]; queries: string[] } {
  const passages = new Set<string>();
  const queries = new Set<string>();
  for (const c of cases) {
    for (const d of c.documents) for (const p of passageInputs(d.markdown)) passages.add(p);
    queries.add(queryInput(c.query));
  }
  const sorted = (s: Set<string>) => [...s].sort((a, b) => textKey(a).localeCompare(textKey(b)));
  return { passages: sorted(passages), queries: sorted(queries) };
}

/** One hash over what was embedded: the sorted keys of passages and questions. */
export const textsSha256 = (passageKeys: string[], queryKeys: string[]) =>
  textKey(`p:${[...passageKeys].sort().join(",")}\nq:${[...queryKeys].sort().join(",")}`);

const ENCODING = "float32-le-base64";

const Fixture = z.object({
  format: z.literal(1),
  set: z.string().min(1),
  vendor: z.string().min(1),
  model: z.string().min(1),
  dims: z.number().int().positive(),
  createdAt: z.string().datetime(),
  /** The version of the cutting into passages it was made with (versions.ts, `r-`). */
  parser: z.string().nullable(),
  inputs: z.object({ passageChars: z.number().int(), queryChars: z.number().int() }),
  textsSha256: z.string().regex(/^[0-9a-f]{64}$/),
  encoding: z.literal(ENCODING),
  passages: z.record(z.string().regex(/^[0-9a-f]{64}$/), z.string()),
  queries: z.record(z.string().regex(/^[0-9a-f]{64}$/), z.string()),
});
export type VectorFixtureFile = z.infer<typeof Fixture>;

export const encodeVector = (v: number[]) => Buffer.from(new Float32Array(v).buffer).toString("base64");

function decodeVector(b64: string, dims: number): number[] | null {
  const buf = Buffer.from(b64, "base64");
  if (buf.length !== dims * 4) return null;
  const out: number[] = [];
  for (let i = 0; i < dims; i++) {
    const x = buf.readFloatLE(i * 4);
    if (!Number.isFinite(x)) return null;
    out.push(x);
  }
  return out;
}

/** A model's name as part of a file name. */
export const modelSlug = (model: string) => model.replace(/[^\w.-]+/g, "_");

/** The fixture of a set of the repository for a model. */
export const fixturePath = (set: string, model: string, dir = VECTOR_DIR) =>
  join(dir, `${set}.${modelSlug(model)}.json.gz`);

/** The fixture of a holdout set: next to its file, never in the repository. */
export const holdoutFixturePath = (holdout: string, model: string) => `${holdout}.${modelSlug(model)}.vectors.json.gz`;

/** A fixture as written: gzip of its JSON. */
export const fixtureBytes = (f: VectorFixtureFile) => gzipSync(`${JSON.stringify(f, null, 1)}\n`, { level: 9 });

/** The vectors a run imports, by the key of their text. */
export interface VectorSearch {
  vendor: string;
  model: string;
  dims: number;
  createdAt: string;
  textsSha256: string;
  passage(text: string): number[] | undefined;
  query(text: string): number[] | undefined;
}

/** How a run searches, for the report. */
export interface SearchState {
  mode: "hybrid" | "full_text" | "not_run";
  /** Why full text: a code (below); null when hybrid or not run. */
  reason: FullTextReason | null;
  /** Full text where the organisation searches with vectors: the run does not measure what production does. */
  degraded: boolean;
  /** The embeddings model of the measured organisation's route; null: none or not read. */
  routeModel: string | null;
  fixture: { file: string; vendor: string; model: string; dims: number; createdAt: string; textsSha256: string } | null;
}

export const FULL_TEXT_REASONS = [
  "no_embeddings_route",
  "fixture_missing",
  "model_differs",
  "fixture_invalid",
  "texts_changed",
  "no_pgvector",
] as const;
export type FullTextReason = (typeof FULL_TEXT_REASONS)[number];

export const NOT_RUN: SearchState = { mode: "not_run", reason: null, degraded: false, routeModel: null, fixture: null };

/** What a person reads about a full-text run (console and report). */
export const reasonText: Record<FullTextReason, string> = {
  no_embeddings_route: "the organisation has no embeddings model: full text, as in production",
  fixture_missing: "Embeddings veraltet: Einmal-Skript neu laufen lassen (no fixture for this set and model)",
  model_differs: "Embeddings veraltet: Einmal-Skript neu laufen lassen (the fixture is of another model)",
  fixture_invalid: "Embeddings veraltet: Einmal-Skript neu laufen lassen (the fixture cannot be read)",
  texts_changed: "Embeddings veraltet: Einmal-Skript neu laufen lassen (documents, questions or passages changed)",
  no_pgvector: "the scratch database has no pgvector: full text only",
};

function readFixture(file: string): VectorFixtureFile | null {
  try {
    return Fixture.parse(JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")));
  } catch {
    return null;
  }
}

/**
 * How the retrieve cases of a set are searched: with the fixture's vectors when it is of the route's
 * embeddings model and holds a vector for every text the cases embed; else full text, and why. Worked
 * out before the first case, so a run is never hybrid in part.
 *
 * `routeModel`: the embeddings model of the measured organisation's route; null: it has none (full
 * text, as in production); "default": no route read (a form run), the product's default model.
 */
export function planSearch(opts: {
  cases: readonly RetrieveEvalCase[];
  routeModel: string | null | "default";
  file: string;
  pgvector: boolean;
}): { state: SearchState; vectors: VectorSearch | null } {
  const routeModel = opts.routeModel === "default" ? FIXTURE_DEFAULT.model : opts.routeModel;
  const fullText = (reason: FullTextReason, fixture: SearchState["fixture"] = null) => ({
    state: {
      mode: "full_text" as const,
      reason,
      degraded: reason !== "no_embeddings_route",
      routeModel,
      fixture,
    },
    vectors: null,
  });
  if (!opts.cases.length) return { state: { ...NOT_RUN, routeModel }, vectors: null };
  if (!routeModel) return fullText("no_embeddings_route");
  if (!existsSync(opts.file)) {
    // Another model's fixture of the same set is there: the route's model changed.
    const stem = basename(opts.file).split(".")[0] ?? "";
    let others: string[] = [];
    try {
      others = readdirSync(dirname(opts.file)).filter((f) => f.startsWith(`${stem}.`) && f.endsWith(".json.gz"));
    } catch {
      others = [];
    }
    return fullText(others.length ? "model_differs" : "fixture_missing");
  }
  const f = readFixture(opts.file);
  if (!f) return fullText("fixture_invalid");
  const info = {
    file: basename(opts.file),
    vendor: f.vendor,
    model: f.model,
    dims: f.dims,
    createdAt: f.createdAt,
    textsSha256: f.textsSha256,
  };
  if (f.model !== routeModel) return fullText("model_differs", info);
  const passages = new Map<string, number[]>();
  const queries = new Map<string, number[]>();
  for (const [into, from] of [
    [passages, f.passages],
    [queries, f.queries],
  ] as const) {
    for (const [k, b64] of Object.entries(from)) {
      const v = decodeVector(b64, f.dims);
      if (!v) return fullText("fixture_invalid", info);
      into.set(k, v);
    }
  }
  const needed = retrieveTexts(opts.cases);
  if (needed.passages.some((t) => !passages.has(textKey(t))) || needed.queries.some((t) => !queries.has(textKey(t))))
    return fullText("texts_changed", info);
  if (!opts.pgvector) return fullText("no_pgvector", info);
  return {
    state: { mode: "hybrid", reason: null, degraded: false, routeModel, fixture: info },
    vectors: {
      vendor: f.vendor,
      model: f.model,
      dims: f.dims,
      createdAt: f.createdAt,
      textsSha256: f.textsSha256,
      passage: (text) => passages.get(textKey(text)),
      query: (text) => queries.get(textKey(text)),
    },
  };
}

/** The retrieve cases of a set a run takes. */
export const retrieveCases = (set: EvalSet, stages: ReadonlySet<string> | null) =>
  stages && !stages.has("retrieve") ? [] : set.cases.filter((c): c is RetrieveEvalCase => c.stage === "retrieve");

/** What the one-time script shows before it sends anything: the cases, their documents' titles and questions; of set B only counts. */
export function describeTexts(
  name: string,
  cases: readonly RetrieveEvalCase[],
  texts: ReturnType<typeof retrieveTexts>,
  holdout: boolean,
): string[] {
  const chars = [...texts.passages, ...texts.queries].reduce((s, t) => s + t.length, 0);
  const head = `${name}: ${cases.length} retrieve cases, ${texts.passages.length} passages and ${texts.queries.length} questions, ${chars} characters (about ${Math.ceil(chars / 4)} tokens)`;
  if (holdout) return [head];
  return [
    head,
    ...cases.flatMap((c) => [
      `  ${c.id}: "${c.query}"`,
      ...c.documents.map((d) => `    - ${d.title} (${d.language}, ${d.markdown.length} characters)`),
    ]),
  ];
}

/** A fixture failed to be made: a code, never what was sent. */
export class FixtureError extends Error {
  constructor(readonly code: "vectors_missing" | "vectors_invalid") {
    super(code);
  }
}

/**
 * The fixture of a set's texts (the one-time script): each passage and question embedded once, every
 * vector checked (one per text, all of one size, finite numbers), keyed by its text's SHA-256.
 */
export async function buildFixture(o: {
  set: string;
  texts: ReturnType<typeof retrieveTexts>;
  vendor: string;
  model: string;
  parser: string | null;
  createdAt: string;
  embed: (texts: string[]) => Promise<number[][]>;
}): Promise<VectorFixtureFile> {
  const passages = o.texts.passages.length ? await o.embed(o.texts.passages) : [];
  const queries = await o.embed(o.texts.queries);
  const dims = queries[0]?.length ?? 0;
  if (!dims || passages.length !== o.texts.passages.length || queries.length !== o.texts.queries.length)
    throw new FixtureError("vectors_missing");
  if ([...passages, ...queries].some((v) => v.length !== dims || v.some((x) => !Number.isFinite(x))))
    throw new FixtureError("vectors_invalid");
  const passageKeys = o.texts.passages.map(textKey);
  const queryKeys = o.texts.queries.map(textKey);
  return {
    format: 1,
    set: o.set,
    vendor: o.vendor,
    model: o.model,
    dims,
    createdAt: o.createdAt,
    parser: o.parser,
    inputs: { passageChars: EMBED_PASSAGE_CHARS, queryChars: EMBED_QUERY_CHARS },
    textsSha256: textsSha256(passageKeys, queryKeys),
    encoding: ENCODING,
    passages: Object.fromEntries(passages.map((v, i) => [passageKeys[i], encodeVector(v)])),
    queries: Object.fromEntries(queries.map((v, i) => [queryKeys[i], encodeVector(v)])),
  };
}
