/**
 * Translates the web app's catalogs with DeepL and checks the sense with a model (ADR 0240).
 *
 *   pnpm i18n:translate --locale et[,fr] [--ns marketing,nav] [--fresh] [--limit 200] [--dry] [--no-review] [--review-only] [--export <dir>]
 *
 * - Only texts that are new or whose English changed are sent (translation/lock.json); a language's
 *   existing texts without a lock entry are kept and adopted, unless --fresh.
 * - Each request carries where its texts stand: the area, the section and the English texts around them.
 * - translation/overrides/<locale>.json wins over every run, as long as the English it was written
 *   for (`source`, a hash) is unchanged; an outdated one is skipped and listed in the report. A text
 *   with a valid override is not sent to DeepL, and its English is locked.
 * - --export writes each namespace's texts with their context as JSON, for a sense check outside the run.
 * - The report goes to .local/i18n/ in the repository: counts, characters billed, and every text the
 *   check still flags, with its problem and a suggestion.
 * Keys: DEEPL_API_KEY or .local/deepl; ANTHROPIC_API_KEY or .local/anthropic (without it, no sense check).
 * Without a DeepL key the run still writes the catalogs when no text has to be sent (e.g. after English parts moved).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { isPrepared, LANGUAGES } from "@academy/contracts";
import {
  englishHash,
  fixedTexts,
  flatten,
  hasOwn,
  load,
  namespaces,
  rebuild,
  readJson,
  sameLayout,
  TRANSLATION,
  write,
  writeIndex,
  writeJson,
  writeLock,
  type Tree,
} from "./catalog.js";
import { translate, type DeepLRun } from "./deepl.js";
import {
  diagramLabel,
  diagramParts,
  joinPlural,
  pluralOf,
  pluralSentences,
  protect,
  protectSentence,
  shape,
  unprotect,
} from "./protect.js";
import { Reviewer, type Verdict } from "./review.js";

interface Config {
  /** Namespaces that stay English (the platform area, ADR 0236). */
  englishOnly: string[];
  /** Names that are never translated. */
  keep: string[];
  /** What each namespace is, for the context. */
  areas: Record<string, string>;
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const ROOT = resolve(TRANSLATION, "../../../../../..");
/** A key from the environment, else from `.local/<name>` here or in a folder above (worktrees). */
function secret(env: string, file: string): string | null {
  if (process.env[env]) return process.env[env]!.trim();
  for (let dir = ROOT; ; dir = dirname(dir)) {
    const path = join(dir, ".local", file);
    if (existsSync(path)) return readFileSync(path, "utf8").trim();
    if (dirname(dir) === dir) return null;
  }
}

const anthropicKey = flag("no-review") || flag("dry") ? null : secret("ANTHROPIC_API_KEY", "anthropic");
/** The sense check, when there is a key for it. */
const currentReviewer: Reviewer | null = anthropicKey ? new Reviewer(anthropicKey) : null;

const hash = englishHash;

interface Flag {
  key: string;
  english: string;
  translation: string;
  problem: string;
  suggestion: string | null;
}

/** What the command line asks for, read once before the languages run. */
interface Plan {
  locales: string[];
  config: Config;
  /** The namespaces this run goes through, in the English index's order. */
  chosen: { key: string; file: string }[];
  limit: number;
  dry: boolean;
  deeplKey: string | null;
  lock: Record<string, Record<string, string>>;
}

/** One language's run across its namespaces: what it sends, locks and flags. */
interface LanguageRun {
  locale: string;
  run: DeepLRun;
  overrides: Record<string, { text: string; source: string; why?: string }>;
  locked: Record<string, string>;
  flags: Flag[];
  sent: number;
  reviewed: number;
  /** Texts this language may still send (--limit), shared by its namespaces in their order. */
  budget: number;
}

/** A namespace as one language has it: the English, the language's own texts and what is to be sent. */
interface Namespace {
  ns: { key: string; file: string };
  english: Tree;
  englishFlat: Map<string, string>;
  existing: Map<string, string>;
  /** The texts the language keeps or gets in this run, by path. */
  result: Map<string, string>;
  /** The paths to send to DeepL. */
  todo: string[];
  fixed: Map<string, string>;
}

async function main() {
  const plan = readPlan();
  for (const locale of plan.locales) {
    const lang = startLanguage(plan, locale);
    for (const ns of plan.chosen) await runNamespace(plan, lang, ns);
    writeReport(plan, lang);
  }
}

/** The run's languages, namespaces, limit, mode, DeepL key and the lock as it is. */
function readPlan(): Plan {
  const locales = (option("locale") ?? "").split(",").filter(Boolean);
  if (!locales.length || !locales.every((l) => isPrepared(l) && l !== "en"))
    throw new Error("--locale: one or more of the prepared target languages, e.g. --locale et,fr");
  const config = readJson<Config>(join(TRANSLATION, "config.json"), { englishOnly: ["operator"], keep: [], areas: {} });
  const wanted = option("ns")?.split(",");
  const all = namespaces().filter((n) => !config.englishOnly.includes(n.file));
  const chosen = wanted ? all.filter((n) => wanted.includes(n.file) || wanted.includes(n.key)) : all;
  const limit = Number(option("limit") ?? Infinity);
  const dry = flag("dry");
  const deeplKey = dry ? "" : secret("DEEPL_API_KEY", "deepl");
  const lock = readJson<Record<string, Record<string, string>>>(join(TRANSLATION, "lock.json"), {});
  return { locales, config, chosen, limit, dry, deeplKey, lock };
}

/** A language's run before its first namespace: its overrides and its part of the lock. */
function startLanguage(plan: Plan, locale: string): LanguageRun {
  const run: DeepLRun = { key: plan.deeplKey ?? "", billed: 0 };
  const overrides = readJson<LanguageRun["overrides"]>(join(TRANSLATION, "overrides", `${locale}.json`), {});
  const locked = (plan.lock[locale] ??= {});
  return { locale, run, overrides, locked, flags: [], sent: 0, reviewed: 0, budget: plan.limit };
}

/** One namespace for one language: its texts planned, then exported, checked, estimated, or translated and written. */
async function runNamespace(plan: Plan, lang: LanguageRun, ns: { key: string; file: string }): Promise<void> {
  const n = await planTexts(lang, ns);
  // The texts as they are, by section with where they stand, for a sense check outside the run (ADR 0240).
  if (option("export")) return exportTexts(plan.config, lang.locale, n);
  if (flag("review-only")) return reviewExisting(lang, n);
  // A dry run also lists the overrides written for an earlier English (test/i18n-open-texts.test.ts wants none).
  if (plan.dry) {
    applyOverrides(lang, n);
    return estimate(lang, n);
  }
  const overridden = Object.keys(lang.overrides).some((k) => k.startsWith(`${ns.key}.`));
  const refix = [...n.fixed].some(([p, v]) => n.existing.get(p) !== v);
  if (!n.todo.length && !overridden && !refix && sameLayout(lang.locale, ns.file)) return;
  // Without a key the run still writes what needs no DeepL (overrides, the files' layout); it stops at the
  // first namespace with texts to send.
  if (n.todo.length && !lang.run.key)
    throw new Error(
      `no DeepL key for ${n.todo.length} texts in ${ns.file}: set DEEPL_API_KEY or put it in .local/deepl`,
    );
  await translateTodo(plan.config, lang, n);
  applyOverrides(lang, n);
  await write(
    lang.locale,
    ns.file,
    rebuild(n.english, (p) => n.result.get(p) ?? n.existing.get(p) ?? n.englishFlat.get(p)!) as Tree,
  );
  writeIndex(
    lang.locale,
    (file) => !plan.config.englishOnly.includes(file) && (file === ns.file || hasOwn(lang.locale, file)),
  );
  writeLock(join(TRANSLATION, "lock.json"), plan.lock);
}

/**
 * Which texts of a namespace the language keeps and which go to DeepL: new ones, those whose English changed
 * since the lock, or all with --fresh, as far as the language's budget goes. An override written for the English
 * as it is wins anyway: DeepL is not asked, the English is locked.
 */
async function planTexts(lang: LanguageRun, ns: { key: string; file: string }): Promise<Namespace> {
  const english = (await load("en", ns.file))!;
  const englishFlat = flatten(english);
  const existing = hasOwn(lang.locale, ns.file)
    ? flatten((await load(lang.locale, ns.file)) ?? {})
    : new Map<string, string>();
  const n: Namespace = {
    ns,
    english,
    englishFlat,
    existing,
    result: new Map(),
    todo: [],
    fixed: fixedTexts(ns.file, lang.locale),
  };
  for (const [path, text] of englishFlat) {
    const key = `${ns.key}.${path}`;
    if (n.fixed.has(path)) {
      n.result.set(path, n.fixed.get(path)!);
      continue;
    }
    const had = existing.get(path);
    const fresh =
      flag("fresh") || had === undefined || (lang.locked[key] !== undefined && lang.locked[key] !== hash(text));
    if (fresh && lang.overrides[key]?.source === hash(text)) {
      lang.locked[key] = hash(text);
      continue;
    }
    if (!fresh) {
      n.result.set(path, had!);
      lang.locked[key] ??= hash(text);
    } else if (lang.budget > 0) {
      n.todo.push(path);
      lang.budget--;
    }
  }
  return n;
}

/** Writes the language's texts of the namespace with their context as JSON (--export). */
function exportTexts(config: Config, locale: string, n: Namespace): void {
  const out: { key: string; context: string; english: string; translation: string }[] = [];
  for (const [path, text] of n.englishFlat) {
    const had = n.existing.get(path);
    if (had === undefined) continue;
    const section = parentOf(path);
    out.push({
      key: `${n.ns.key}.${path}`,
      context: contextOf(config, n.ns.file, section, n.englishFlat),
      english: text,
      translation: had,
    });
  }
  writeJson(join(resolve(option("export")!), `${locale}-${n.ns.file}.json`), out);
}

/** Checks the language's existing texts of the namespace without changing them (--review-only). */
async function reviewExisting(lang: LanguageRun, n: Namespace): Promise<void> {
  if (currentReviewer)
    await reviewSection({
      locale: lang.locale,
      file: n.ns.file,
      paths: [...n.existing.keys()],
      texts: n.existing,
      englishFlat: n.englishFlat,
      retry: null,
      flags: lang.flags,
      count: () => (lang.reviewed += 1),
    });
}

/** Counts what the namespace would send (--dry): a plural counts once per sentence DeepL gets. */
function estimate(lang: LanguageRun, n: Namespace): void {
  const chars = n.todo.reduce((sum, p) => {
    const plural = pluralOf(n.englishFlat.get(p)!);
    const one = n.englishFlat.get(p)!.length;
    return sum + (plural && plural !== "many" ? one * pluralSentences(plural, lang.locale).length : one);
  }, 0);
  console.log(`${lang.locale} ${n.ns.file}: ${n.todo.length} texts, about ${chars} characters`);
  lang.run.billed += chars;
}

/**
 * Sends the namespace's texts to DeepL by parent entry, so each request carries only the texts right around it as
 * context: a large section as context let DeepL take short texts' wording from it ("Audit trail", in a trial run).
 */
async function translateTodo(config: Config, lang: LanguageRun, n: Namespace): Promise<void> {
  const sections = new Map<string, string[]>();
  for (const path of n.todo) {
    const section = parentOf(path);
    sections.set(section, [...(sections.get(section) ?? []), path]);
  }
  for (const [section, paths] of sections)
    for (let i = 0; i < paths.length; i += 40) {
      await translateChunk(config, lang, n, { section, chunk: paths.slice(i, i + 40) });
      console.log(
        `${lang.locale} ${n.ns.file}${section ? `.${section}` : ""}: ${Math.min(i + 40, paths.length)}/${paths.length}`,
      );
    }
}

/** Up to 40 texts of one section: translated, kept when their placeholders survived, locked, then checked. */
async function translateChunk(
  config: Config,
  lang: LanguageRun,
  n: Namespace,
  { section, chunk }: { section: string; chunk: string[] },
): Promise<void> {
  const context = contextOf(config, n.ns.file, section, n.englishFlat);
  const to = { run: lang.run, locale: lang.locale, context, keep: config.keep };
  const done = await translateTexts(
    to,
    chunk.map((p) => n.englishFlat.get(p)!),
  );
  chunk.forEach((p, j) => {
    const text = done[j]!;
    const english = n.englishFlat.get(p)!;
    if (!sameShape(english, text)) {
      lang.flags.push({
        key: `${n.ns.key}.${p}`,
        english,
        translation: text,
        problem: "placeholders or marked parts were lost; the English text is kept",
        suggestion: null,
      });
      return;
    }
    n.result.set(p, text);
    lang.locked[`${n.ns.key}.${p}`] = hash(english);
  });
  lang.sent += chunk.length;
  if (currentReviewer)
    await reviewSection({
      locale: lang.locale,
      file: n.ns.file,
      paths: chunk.filter((p) => n.result.has(p)),
      texts: n.result,
      englishFlat: n.englishFlat,
      retry: { run: lang.run, context, keep: config.keep },
      flags: lang.flags,
      count: () => (lang.reviewed += 1),
      nsKey: n.ns.key,
      locked: lang.locked,
    });
}

/** The language's overrides for the namespace: each one written for the English as it is wins; others are flagged. */
function applyOverrides(lang: LanguageRun, n: Namespace): void {
  for (const [key, o] of Object.entries(lang.overrides)) {
    if (!key.startsWith(`${n.ns.key}.`)) continue;
    const path = key.slice(n.ns.key.length + 1);
    const english = n.englishFlat.get(path);
    if (english === undefined) continue;
    if (o.source !== hash(english)) {
      lang.flags.push({
        key,
        english,
        translation: o.text,
        problem: "override written for an earlier English text: skipped, check it",
        suggestion: null,
      });
      continue;
    }
    n.result.set(path, o.text);
  }
}

/** The language's report in .local/i18n/: counts, characters billed and every text still flagged. */
function writeReport(plan: Plan, lang: LanguageRun): void {
  const reviewer = currentReviewer;
  const { locale, run, flags } = lang;
  const report = [
    `# Translation run ${locale} (${LANGUAGES[locale as keyof typeof LANGUAGES].native}), ${new Date().toISOString().slice(0, 16)}`,
    "",
    `- Namespaces: ${plan.chosen.map((n) => n.file).join(", ")}`,
    `- Texts sent to DeepL: ${lang.sent}; characters billed: ${run.billed}${plan.dry ? " (estimate, nothing sent)" : ""}`,
    `- Sense check: ${reviewer ? `${lang.reviewed} texts checked, ${reviewer.input} input / ${reviewer.output} output tokens` : "not run (no Anthropic key)"}`,
    `- Still flagged: ${flags.length}`,
    "",
    ...flags.flatMap((f) => [
      `## ${f.key}`,
      "",
      `- English: ${f.english}`,
      `- Now: ${f.translation}`,
      `- Problem: ${f.problem}`,
      ...(f.suggestion ? [`- Suggested: ${f.suggestion}`] : []),
      "",
    ]),
  ].join("\n");
  const path = join(
    ROOT,
    ".local",
    "i18n",
    `${new Date().toISOString().slice(0, 10)}-${locale}${plan.dry ? "-dry" : ""}.md`,
  );
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, report);
  console.log(`${locale}: ${lang.sent} sent, ${run.billed} characters, ${flags.length} flagged → ${path}`);
}

/** The entry a text belongs to: its key without the last part. */
const parentOf = (path: string) => (path.includes(".") ? path.slice(0, path.lastIndexOf(".")) : "");

function contextOf(config: Config, file: string, section: string, english: Map<string, string>): string {
  // DeepL reads the context as XML too: the texts go in without their tags, escaped.
  const plain = (t: string) =>
    t
      .replace(/<\/?\w+>/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\n/g, " ");
  const around = [...english].filter(([p]) => parentOf(p) === section).map(([, t]) => plain(t));
  let neighbours = "";
  for (const t of around) {
    if (neighbours.length + t.length > 800) break;
    neighbours += `${neighbours ? " | " : ""}${t}`;
  }
  return [
    "User interface of an online learning portal for learners and organisations.",
    config.areas[file] ? `Area: ${config.areas[file]}` : `Area: ${file}.`,
    section ? `Section: ${section}.` : "",
    neighbours ? `Texts shown together with it: ${neighbours}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Placeholders and marked parts kept (a plural's variable and branches count as its placeholders). */
function sameShape(english: string, translated: string): boolean {
  const a = shape(english);
  const b = shape(translated);
  return a.tags.join() === b.tags.join() && a.placeholders.every((p) => b.placeholders.includes(p));
}

/** Where translated texts go: the run that bills them, the language, their context and the names kept as they are. */
interface Target {
  run: DeepLRun;
  locale: string;
  context: string;
  keep: string[];
}

/** Translates catalog texts: plain ones as one XML text each, a plural as a whole sentence per category. */
async function translateTexts(to: Target, texts: string[], extra: string[] = []): Promise<string[]> {
  const { run, locale, context, keep } = to;
  const sent: string[] = [];
  const plans = texts.map((text) => {
    const diagram = diagramParts(text);
    if (diagram) {
      const at = sent.length;
      sent.push(...diagram.filter((_, i) => i % 2).map((label) => protect(label, keep)));
      return { at, diagram };
    }
    const plural = pluralOf(text);
    if (plural && plural !== "many") {
      const sentences = pluralSentences(plural, locale);
      const at = sent.length;
      sent.push(...sentences.map((s) => protectSentence(s.text, keep)));
      return { at, plural, sentences };
    }
    sent.push(protect(text, keep));
    return { at: sent.length - 1 };
  });
  const out: string[] = [];
  for (let i = 0; i < sent.length; i += 50)
    out.push(...(await translate(run, sent.slice(i, i + 50), locale, context, extra)));
  return plans.map((plan) => {
    if ("diagram" in plan && plan.diagram)
      return plan.diagram
        .map((part, i) => (i % 2 ? diagramLabel(unprotect(out[plan.at + (i - 1) / 2]!)) : part))
        .join("");
    return "plural" in plan && plan.plural
      ? joinPlural(
          plan.plural.variable,
          plan.sentences.map((s, j) => ({ branch: s.branch, xml: out[plan.at + j]! })),
        )
      : unprotect(out[plan.at]!);
  });
}

/** A section's translations to check, and where a flagged one may be sent again (null: only report it). */
interface ReviewRequest {
  locale: string;
  file: string;
  paths: string[];
  texts: Map<string, string>;
  englishFlat: Map<string, string>;
  retry: { run: DeepLRun; context: string; keep: string[] } | null;
  flags: Flag[];
  count: () => void;
  /** The namespace's key in the lock and the report; the file name when not given. */
  nsKey?: string;
  locked?: Record<string, string>;
}

/**
 * Checks a section's translations; a flagged one goes to DeepL once more with the problem as an
 * instruction and is checked again; what is still flagged goes into the report.
 */
async function reviewSection(r: ReviewRequest) {
  const reviewer = currentReviewer;
  if (!reviewer) return;
  const nsKey = r.nsKey ?? r.file;
  for (let i = 0; i < r.paths.length; i += 40) {
    const chunk = r.paths.slice(i, i + 40);
    const context = r.retry?.context ?? `Area: ${r.file}.`;
    const verdicts = await reviewer.review(
      r.locale,
      context,
      chunk.map((p) => ({ key: p, english: r.englishFlat.get(p)!, translation: r.texts.get(p)! })),
    );
    chunk.forEach(() => r.count());
    for (const v of verdicts.filter((x) => !x.ok && chunk.includes(x.key))) {
      const left = await settleVerdict(reviewer, r, nsKey, v);
      if (left) r.flags.push(left);
    }
  }
}

/**
 * A flagged translation: sent to DeepL once more with the problem as an instruction and checked again when the
 * request allows it. Returns the flag that stays for the report, or null when the second translation passes.
 */
async function settleVerdict(reviewer: Reviewer, r: ReviewRequest, nsKey: string, v: Verdict): Promise<Flag | null> {
  const english = r.englishFlat.get(v.key)!;
  let now = r.texts.get(v.key)!;
  let last: Verdict = v;
  if (r.retry) {
    const to = { run: r.retry.run, locale: r.locale, context: r.retry.context, keep: r.retry.keep };
    const [again] = await translateTexts(
      to,
      [english],
      [`A reviewer found in an earlier translation of this text: ${v.problem}`],
    );
    if (again && sameShape(english, again)) {
      const [second] = await reviewer.review(r.locale, r.retry.context, [{ key: v.key, english, translation: again }]);
      now = again;
      r.texts.set(v.key, again);
      if (r.locked) r.locked[`${nsKey}.${v.key}`] = hash(english);
      if (second?.ok) return null;
      last = second ?? v;
    }
  }
  return {
    key: `${nsKey}.${v.key}`,
    english,
    translation: now,
    problem: last.problem ?? "flagged",
    suggestion: last.suggestion,
  };
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
