import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "./schema.mjs";
import { t } from "./messages.mjs";
import { yaml } from "./yaml.mjs";

/*
 * Scenarios (ADR 0549): YAML files in the project's scenarios/ folder, or the templates in the image.
 * A file may build on another (`extends`) and take in shared pieces (`include`); every file is checked
 * against scenario.schema.json on its own, so a finding names its file and line, and the whole
 * scenario then for what only it can show (an unknown persona, a missing attachment).
 */

const here = dirname(fileURLToPath(import.meta.url));
export const TEMPLATES_DIR = join(here, "..", "scenarios");
const SCHEMA = JSON.parse(readFileSync(join(here, "scenario.schema.json"), "utf8"));

export const DEFAULTS = {
  language: "de",
  domain: "example.lab",
  company: "Muster & Partner GmbH",
  timeZone: "Europe/Berlin",
  harness: "H4",
  model: "standard",
};
export { SUPPORTED_HARNESSES } from "./guard.mjs";

/** Where each persona, list item and field came from: { src, path }. */
const ORIGIN = new WeakMap();
const isYaml = (name) => /\.ya?ml$/i.test(name);
const nameOf = (file) => basename(file).replace(/\.ya?ml$/i, "");

/** The scenarios one can choose: the project's (abstract ones left out), else the image's templates. */
export function listScenarios(projectDir) {
  const from = (dir) =>
    existsSync(dir)
      ? readdirSync(dir)
          .filter(isYaml)
          .sort()
          .map((f) => join(dir, f))
      : [];
  const own = from(projectDir);
  const files = own.length ? own : from(TEMPLATES_DIR);
  return files.flatMap((file) => {
    try {
      const data = yaml.parse(readFileSync(file, "utf8"));
      if (data?.abstract) return [];
      return [{ name: nameOf(file), file, title: typeof data?.title === "string" ? data.title : nameOf(file) }];
    } catch {
      return [{ name: nameOf(file), file, title: nameOf(file) }];
    }
  });
}

/** A file a scenario names: plain relative paths only. */
function safeRelative(path) {
  return !isAbsolute(path) && !normalize(path).split(/[\\/]/).includes("..");
}

/** The file `extends` names: next to the scenario, in the project's folder, then in the templates. */
function findScenarioFile(name, fromDir, projectDir) {
  const file = isYaml(name) ? name : `${name}.yaml`;
  for (const dir of [fromDir, projectDir, TEMPLATES_DIR]) {
    if (dir && existsSync(join(dir, file))) return join(dir, file);
  }
  return null;
}

/** The line of a path in a file (1-based), or of the nearest part of it that is there. */
function lineOf(src, path, onKey = false) {
  for (let p = path; ; p = p.slice(0, -1)) {
    const parent = p.length ? src.doc.getIn(p.slice(0, -1), true) : null;
    const pair = onKey && parent?.items ? parent.items.find((i) => i.key?.value === p.at(-1)) : null;
    const node = pair?.key ?? (p.length ? src.doc.getIn(p, true) : src.doc.contents);
    if (node?.range) return src.lc.linePos(node.range[0]).line;
    if (!p.length) return 1;
  }
}

function message(lang, f) {
  const field = f.path.length ? f.path.join(".") : "/";
  const params = { ...f, field, key: f.key, allowed: f.allowed?.join(", "), value: JSON.stringify(f.value) };
  if (f.kind === "type") params.expected = f.expected.map((x) => t(lang, `type.${x}`)).join(" / ");
  return t(lang, `schema.${f.kind}`, params);
}

/** One file read and checked on its own. */
function readOne(file, lang, errors) {
  const text = readFileSync(file, "utf8");
  const lc = new yaml.LineCounter();
  const doc = yaml.parseDocument(text, { lineCounter: lc, prettyErrors: false });
  const src = { file, dir: dirname(file), doc, lc };
  if (doc.errors.length) {
    for (const e of doc.errors)
      errors.push({ file, line: e.linePos?.[0]?.line ?? 1, message: t(lang, "yaml.syntax", { detail: e.code }) });
    return null;
  }
  const data = doc.toJS() ?? {};
  for (const f of check(SCHEMA, data, SCHEMA))
    errors.push({ file, line: lineOf(src, f.path, f.onKey), message: message(lang, f) });
  return { data: typeof data === "object" && !Array.isArray(data) ? data : {}, src };
}

const note = (value, src, path) => {
  if (value && typeof value === "object") ORIGIN.set(value, { src, path });
};

const NAMED = new Set(["events", "checks"]);

function mergeNamed(target, list, src, key) {
  const out = [...(target[key] ?? [])];
  list.forEach((item, i) => {
    note(item, src, [key, i]);
    const at = out.findIndex((x) => x.name === item.name);
    if (at >= 0) out[at] = item;
    else out.push(item);
  });
  target[key] = out;
}

/** `add` over `base`: personas by key, seed lists appended, events and checks by name, the rest replaced. */
function mergeInto(base, add, src) {
  base.__fields ??= {};
  for (const [key, value] of Object.entries(add)) {
    if (key === "extends" || key === "include") continue;
    if (key === "personas") {
      base.personas ??= {};
      for (const [k, p] of Object.entries(value ?? {})) {
        base.personas[k] = p;
        note(p, src, ["personas", k]);
      }
    } else if (key === "seed") {
      base.seed ??= {};
      for (const [k, list] of Object.entries(value ?? {})) {
        (list ?? []).forEach((item, i) => note(item, src, ["seed", k, i]));
        base.seed[k] = [...(base.seed[k] ?? []), ...(list ?? [])];
      }
    } else if (NAMED.has(key)) mergeNamed(base, value ?? [], src, key);
    else {
      base[key] = value;
      base.__fields[key] = { src, path: [key] };
    }
  }
}

function resolveFile(file, ctx, chain = []) {
  if (chain.includes(file)) {
    ctx.errors.push({
      file,
      line: 1,
      message: t(ctx.lang, "extends.loop", { chain: [...chain, file].map(nameOf).join(" → ") }),
    });
    return {};
  }
  const own = readOne(file, ctx.lang, ctx.errors);
  if (!own) return {};
  ctx.sources.push(own.src);
  const { data, src } = own;
  let result = {};
  if (typeof data.extends === "string") {
    const parent = findScenarioFile(data.extends, src.dir, ctx.projectDir);
    if (parent) result = resolveFile(parent, ctx, [...chain, file]);
    else ctx.errors.push(at(src, ["extends"], t(ctx.lang, "file.missing", { file: data.extends })));
  }
  for (const [i, inc] of [data.include ?? []].flat().entries()) includeFile(result, inc, src, i, ctx);
  mergeInto(result, data, src);
  return result;
}

function includeFile(result, inc, src, i, ctx) {
  const path = Array.isArray(src.doc.toJS()?.include) ? ["include", i] : ["include"];
  if (typeof inc !== "string") return;
  if (!safeRelative(inc)) return ctx.errors.push(at(src, path, t(ctx.lang, "file.path", { file: inc })));
  const file = join(src.dir, inc);
  if (!existsSync(file)) return ctx.errors.push(at(src, path, t(ctx.lang, "file.missing", { file: inc })));
  const part = readOne(file, ctx.lang, ctx.errors);
  if (!part) return;
  ctx.sources.push(part.src);
  if (part.data.extends !== undefined || part.data.include !== undefined)
    ctx.errors.push({ file, line: 1, message: t(ctx.lang, "include.nested") });
  mergeInto(result, part.data, part.src);
}

const at = (src, path, msg) => ({ file: src.file, line: lineOf(src, path), message: msg });

/** Where an item of the merged scenario came from, for a finding about it. */
export function origin(value) {
  return ORIGIN.get(value) ?? null;
}

export function errorAt(value, sub, msg) {
  const o = ORIGIN.get(value);
  if (!o) return { file: "", line: 0, message: msg };
  return at(o.src, [...o.path, ...sub], msg);
}

/** The language a file asks for, read before anything is checked, so the findings are in it. */
function languageOf(file) {
  try {
    const lang = yaml.parse(readFileSync(file, "utf8"))?.language;
    return lang === "en" ? "en" : "de";
  } catch {
    return "de";
  }
}

/**
 * The scenario `name` (a file in the project's folder or a template), merged and checked:
 * `{ scenario, errors, warnings }`. With errors the scenario is not to be used.
 */
export async function loadScenario(name, projectDir) {
  const { normalizeScenario } = await import("./scenario-rules.mjs");
  const file = findScenarioFile(name, projectDir, projectDir);
  if (!file)
    return {
      scenario: null,
      errors: [{ file: "", line: 0, message: t("de", "scenario.unknown", { name }) }],
      warnings: [],
    };
  const ctx = { lang: languageOf(file), errors: [], warnings: [], sources: [], projectDir };
  const merged = resolveFile(file, ctx);
  if (ctx.errors.length) return { scenario: null, errors: ctx.errors, warnings: ctx.warnings };
  const scenario = normalizeScenario(merged, { name, file, lang: merged.language ?? ctx.lang }, ctx);
  return { scenario: ctx.errors.length ? null : scenario, errors: ctx.errors, warnings: ctx.warnings };
}

/** A file a scenario item points to (an attachment, a file's `from`), relative to the file that named it. */
export function readScenarioFile(item, path, lang) {
  const o = ORIGIN.get(item);
  if (!safeRelative(path)) return { error: t(lang, "file.path", { file: path }) };
  const file = join(o?.src.dir ?? ".", path);
  if (!existsSync(file) || !statSync(file).isFile()) return { error: t(lang, "file.missing", { file: path }) };
  return { content: readFileSync(file) };
}
