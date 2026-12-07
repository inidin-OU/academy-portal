import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ENV_BASES } from "./environments/catalog.js";

/**
 * The lab images' recipes in this checkout (infra/lab-images/<key>/): read only by the update
 * (lab-templates-cli.ts), which writes them into the console's templates (ADR 0493). The running
 * system never reads them; nodes build the images assigned to them from the console's tables.
 */

/** A base lab's key: a folder name of infra/lab-images/. */
export const BASE_KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** A recipe's hash: the first 16 hex of the SHA-256 over its files, as the sandbox installer of before made it. */
export const RECIPE_HASH = /^[0-9a-f]{16}$/;
/** A recipe is small: a Dockerfile and a few files beside it. */
const RECIPE_MAX_FILES = 64;
const RECIPE_MAX_BYTES = 1024 * 1024;
/** A path in a recipe: plain segments, no dot-dot, no leading dot. */
const RECIPE_PATH = /^[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/;

export interface BaseRecipe {
  key: string;
  hash: string;
  /** Path in the folder → its content, base64. */
  files: Record<string, string>;
  /** The smoke test the node runs in the new image under gVisor; null for the relay (no shell in it). */
  smoke: string | null;
}

/** What every lab image needs for the wrapper that runs learners' code (infra/lab-images/README.md). */
const WRAPPER_CHECK =
  "for c in sh tar timeout head date; do command -v $c >/dev/null || { echo missing: $c; exit 3; }; done; test -w /work";

/** The smoke test of a key: the wrapper's tools, /work writable, and the language's own answer (the catalogue's). */
export function smokeOf(key: string): string | null {
  if (key === "relay") return null;
  const base = ENV_BASES.find((b) => b.language === key);
  return base ? `${WRAPPER_CHECK} && ${base.smoke}` : WRAPPER_CHECK;
}

/**
 * The recipe's hash over its files (path and content): `sha256sum` of each `./<path>` in byte order,
 * then the SHA-256 of those lines, its first 16 hex (the label of the sandbox installer of before
 * academy.lab.hash).
 */
export function recipeHash(files: { path: string; content: Buffer }[]): string {
  const lines = [...files]
    .map((f) => ({ name: `./${f.path}`, content: f.content }))
    .sort((a, b) => Buffer.compare(Buffer.from(a.name), Buffer.from(b.name)))
    .map((f) => `${createHash("sha256").update(f.content).digest("hex")}  ${f.name}\n`)
    .join("");
  return createHash("sha256").update(lines).digest("hex").slice(0, 16);
}

/** infra/lab-images/ of this checkout or release, looked for upwards from this code; null without one. */
export function findRecipesDir(from = dirname(fileURLToPath(import.meta.url))): string | null {
  let dir = from;
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, "infra", "lab-images");
    if (existsSync(candidate)) return candidate;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

function filesOf(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return filesOf(path);
    return e.isFile() ? [path] : [];
  });
}

/**
 * The recipes in a folder: each subfolder with a Dockerfile. A folder past the limits or with a
 * path that isn't plain is left out, with the reason.
 */
export function readRecipes(dir: string | null): { recipes: BaseRecipe[]; refused: { key: string; why: string }[] } {
  const recipes: BaseRecipe[] = [];
  const refused: { key: string; why: string }[] = [];
  if (!dir) return { recipes, refused };
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const key = entry.name;
    if (!entry.isDirectory()) continue;
    const folder = join(dir, key);
    if (!existsSync(join(folder, "Dockerfile"))) continue;
    if (!BASE_KEY.test(key)) {
      refused.push({ key, why: "the folder's name isn't a key (a-z, 0-9, -)" });
      continue;
    }
    const paths = filesOf(folder).map((p) => relative(folder, p).split(sep).join("/"));
    const bad = paths.find((p) => !RECIPE_PATH.test(p));
    const size = paths.reduce((n, p) => n + statSync(join(folder, p)).size, 0);
    if (bad || paths.length > RECIPE_MAX_FILES || size > RECIPE_MAX_BYTES) {
      refused.push({
        key,
        why: bad ? `the file ${bad} has no plain name` : "the folder is larger than a recipe may be",
      });
      continue;
    }
    const files = paths.map((path) => ({ path, content: readFileSync(join(folder, path)) }));
    recipes.push({
      key,
      hash: recipeHash(files),
      files: Object.fromEntries(files.map((f) => [f.path, f.content.toString("base64")])),
      smoke: smokeOf(key),
    });
  }
  return { recipes: recipes.sort((a, b) => a.key.localeCompare(b.key)), refused };
}
