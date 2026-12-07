import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chainFor, type AiScope } from "../ai/connections.js";
import type { AiRouter } from "../ai/resolver.js";

/**
 * The versions a run is measured with (ADR 0543; rule 7, META-03), next to the model's route: the
 * prompt and output contract come from each call's run record (ADR 0510); here the parts around the
 * model. A version is a hash of what it names, so it changes with every change and nobody has to
 * remember to raise it.
 */

const SRC = join(import.meta.dirname, "..");

/** How documents are read and cut into passages. */
export const PARSER_FILES = [
  "knowledge/chunks.ts",
  "knowledge/chunked.ts",
  "knowledge/markdown-stream.ts",
  "knowledge/read-whole.ts",
  "knowledge/intake-read.ts",
  "knowledge/docling.ts",
  "knowledge/tables",
];

/** How passages are found for a question. */
export const RETRIEVAL_FILES = [
  "knowledge/search.ts",
  "knowledge/codes.ts",
  "knowledge/vectors.ts",
  "knowledge/embed.ts",
];

const filesOf = (rel: string): string[] => {
  const path = join(SRC, rel);
  if (!existsSync(path)) return [];
  if (!rel.endsWith(".ts"))
    return readdirSync(path)
      .filter((f) => f.endsWith(".ts"))
      .sort()
      .map((f) => `${rel}/${f}`);
  return [rel];
};

/** `prefix-` and the start of the SHA-256 of these source files; null where none is there (a built copy). */
export function sourceVersion(prefix: string, files: string[]): string | null {
  const all = files.flatMap(filesOf);
  if (!all.length) return null;
  const h = createHash("sha256");
  for (const f of all)
    h.update(f)
      .update("\0")
      // Line ends as git keeps them: a Windows checkout gives the version a Linux one gives.
      .update(readFileSync(join(SRC, f), "utf8").replaceAll("\r\n", "\n"))
      .update("\0");
  return `${prefix}-${h.digest("hex").slice(0, 12)}`;
}

/** The commit the run's code is at, and whether files differ from it; null outside a checkout. */
export function codeVersion(): { commit: string; changed: boolean } | null {
  try {
    const run = (args: string[]) =>
      execFileSync("git", args, { cwd: SRC, stdio: ["ignore", "pipe", "ignore"] }).toString();
    return {
      commit: run(["rev-parse", "HEAD"]).trim(),
      changed: run(["status", "--porcelain", "--", "."]).trim() !== "",
    };
  } catch {
    return null;
  }
}

export interface Versions {
  code: { commit: string; changed: boolean } | null;
  parser: string | null;
  retrieval: string | null;
  /** The embeddings model of the scope's route, as vendor/model@host; null without one. */
  embedding: string | null;
  /** The set's file: `k-` and its SHA-256. */
  corpus: string;
}

/** The versions of a run of a set (by the SHA-256 of its file) in a scope. */
export async function runVersions(router: AiRouter | null, scope: AiScope, setSha256: string): Promise<Versions> {
  let embedding: string | null = null;
  if (router) {
    const link = chainFor((await router.chains(scope)).chains, "embeddings")[0];
    if (link) {
      let host = "";
      try {
        host = link.endpoint ? `@${new URL(link.endpoint).host}` : "";
      } catch {
        host = "";
      }
      embedding = `${link.vendor}/${link.model}${host}`;
    }
  }
  return {
    code: codeVersion(),
    parser: sourceVersion("r", PARSER_FILES),
    retrieval: sourceVersion("q", RETRIEVAL_FILES),
    embedding,
    corpus: `k-${setSha256}`,
  };
}
