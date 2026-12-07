/**
 * The rules of the topic kits (ADR 0179), without the database: the competency graph, when a
 * version may be approved, blocks ahead of what they need, and what a composition leaves out.
 */
import { createHash } from "node:crypto";
import type {
  KitAuthor,
  KitBlockBody,
  KitCheckKind,
  KitCheckResult,
  KitCheckView,
  KitCompetencyInput,
  KitProjectGap,
  KitTest,
  KitVersionGap,
  KitVersionStatus,
} from "@academy/contracts";

/** A check as stored on a version: made on the text with this hash. */
export interface StoredCheck {
  at: string;
  bodyHash: string;
  by: KitAuthor | null;
  passed: boolean;
  notes: string;
  results: KitCheckResult[];
  /** A review's earlier rounds, newest first, each without its own (ADR 0505): a round used to overwrite the one before. */
  earlier?: StoredCheck[];
}
/** A version's checks, by kind. */
export type StoredChecks = Partial<Record<KitCheckKind, StoredCheck>>;

/** A new check as stored: a review keeps its last three rounds before it (ADR 0505), every other kind replaces its own. */
export function withEarlier(kind: KitCheckKind, check: StoredCheck, prev: StoredCheck | undefined): StoredCheck {
  if (kind !== "review" || !prev) return check;
  const { earlier = [], ...last } = prev;
  return { ...check, earlier: [last, ...earlier].slice(0, 3) };
}

/** A stored check as the API shows it: whether it was made on the text as it is now, and a review's earlier rounds. */
export const checkView = (
  { at, by, passed, notes, results, earlier, bodyHash }: StoredCheck,
  hash: string,
): KitCheckView => ({
  at,
  current: bodyHash === hash,
  by,
  passed,
  notes,
  results,
  ...(earlier?.length
    ? { earlier: earlier.map((e) => ({ at: e.at, by: e.by, passed: e.passed, notes: e.notes, results: e.results })) }
    : {}),
});

/** The hash checks are bound to: the body as parsed (its keys in the schema's order). */
export const bodyHash = (body: KitBlockBody): string => createHash("sha256").update(JSON.stringify(body)).digest("hex");

/** What is wrong with a graph: a key twice, a requirement on an unknown key or on itself, a cycle. Null when none. */
export function graphProblem(competencies: readonly Pick<KitCompetencyInput, "key" | "requires">[]): string | null {
  const keys = new Set<string>();
  for (const c of competencies) {
    if (keys.has(c.key)) return `competency ${c.key} is given twice`;
    keys.add(c.key);
  }
  for (const c of competencies) {
    for (const r of c.requires) {
      if (r === c.key) return `competency ${c.key} requires itself`;
      if (!keys.has(r)) return `competency ${c.key} requires ${r}, which is not in the graph`;
    }
  }
  const requires = new Map(competencies.map((c) => [c.key, c.requires]));
  const state = new Map<string, "open" | "done">();
  const visit = (key: string, path: string[]): string | null => {
    if (state.get(key) === "done") return null;
    if (state.get(key) === "open")
      return `the requirements go round in a circle: ${[...path.slice(path.indexOf(key)), key].join(" → ")}`;
    state.set(key, "open");
    for (const r of requires.get(key) ?? []) {
      const found = visit(r, [...path, key]);
      if (found) return found;
    }
    state.set(key, "done");
    return null;
  };
  for (const c of competencies) {
    const found = visit(c.key, []);
    if (found) return found;
  }
  return null;
}

/**
 * Why a version can't be approved yet. Every check must be made on the text as it is now: examples
 * and exercises run (and give their output), a review by another provider than the author's,
 * claims proven (by their source, or where none can be used by a consensus of other providers),
 * and security claims checked on their own (running code proves nothing about its safety). A
 * variant needs its base approved first.
 */
export function versionGaps(v: {
  body: KitBlockBody;
  bodyHash: string;
  checks: StoredChecks;
  author: KitAuthor | null;
  basedOnStatus: KitVersionStatus | null;
  /** The approved version of the same block, language and variant this one would replace (ADR 0406). */
  approved?: KitBlockBody | null;
  /** Whether it was written to a check list (ADR 0505): then every unit of it is there. */
  listed?: boolean;
}): KitVersionGap[] {
  const gaps: KitVersionGap[] = [];
  if (v.approved && lostAgainst(v.body, v.approved).length) gaps.push("thinner_than_approved");
  const current = (kind: KitCheckKind) => {
    const c = v.checks[kind];
    return c && c.bodyHash === v.bodyHash ? c : null;
  };
  if (v.body.examples.length > 0 || v.body.exercises.length > 0)
    gaps.push(...checkGaps(current("execution"), "examples_not_run", "examples_failed"));
  gaps.push(...reviewGaps(v.author, current("review")));
  // The claims check proves each claim by a source, or where no usable source exists by the consensus of other providers (never a law).
  if (v.body.claims.length > 0 && !current("claims")?.passed) gaps.push("claims_unproven");
  if (v.body.claims.some((c) => c.kind === "security") && !current("security")?.passed) gaps.push("security_unchecked");
  // Nothing taken over from the pages it was written from (ADR 0244): the base, which a translation or variant follows.
  if (v.basedOnStatus === null) gaps.push(...checkGaps(current("originality"), "copy_unchecked", "copy_found"));
  if (v.basedOnStatus !== null && v.basedOnStatus !== "approved") gaps.push("based_on_not_approved");
  return gaps.concat(unitsGaps(v));
}

/** A check's gap: missing, or made and not passed. */
function checkGaps(c: StoredCheck | null, missing: KitVersionGap, failed: KitVersionGap): KitVersionGap[] {
  if (!c) return [missing];
  return c.passed ? [] : [failed];
}

/** The review's gaps: missing, by the author's own provider, or not passed. */
function reviewGaps(author: KitAuthor | null, review: StoredCheck | null): KitVersionGap[] {
  if (!review) return ["review_missing"];
  const gaps: KitVersionGap[] = [];
  if (author && review.by && sameProvider(author, review.by)) gaps.push("review_same_provider");
  if (!review.passed) gaps.push("review_failed");
  return gaps;
}

/** A version written to a check list (ADR 0505) needs every unit of it, checked on its text as it is. */
function unitsGaps(v: { listed?: boolean; checks: StoredChecks; bodyHash: string }): KitVersionGap[] {
  const units = v.checks.units;
  return v.listed && !(units?.passed && units.bodyHash === v.bodyHash) ? ["units_missing"] : [];
}

/** Providers compare by name, not by model: two models of one provider share its blind spots. */
export const sameProvider = (a: KitAuthor, b: KitAuthor) =>
  a.provider.trim().toLowerCase() === b.provider.trim().toLowerCase();

/**
 * Blocks of a module that come before what they need: for each block, the competencies required by
 * those it teaches that neither the block itself, an earlier block of the module, nor an earlier
 * module teaches.
 */
export function moduleOrderGaps(
  blocks: readonly { key: string; teaches: readonly string[] }[],
  requires: ReadonlyMap<string, readonly string[]>,
  taughtBefore: ReadonlySet<string>,
): { block: string; missing: string[] }[] {
  const taught = new Set(taughtBefore);
  const gaps: { block: string; missing: string[] }[] = [];
  for (const b of blocks) {
    const own = new Set(b.teaches);
    const missing = [...new Set(b.teaches.flatMap((c) => requires.get(c) ?? []))]
      .filter((r) => !taught.has(r) && !own.has(r))
      .sort();
    if (missing.length > 0) gaps.push({ block: b.key, missing });
    for (const c of b.teaches) taught.add(c);
  }
  return gaps;
}

/**
 * Why a project template can't be approved yet: every milestone has acceptance tests, and the tests
 * come from another provider than the code (code and tests written together share their mistakes).
 */
export function projectGaps(
  milestones: readonly { tests: readonly KitTest[] }[],
  authors: { code?: KitAuthor; tests?: KitAuthor },
): KitProjectGap[] {
  const gaps: KitProjectGap[] = [];
  if (milestones.some((m) => m.tests.length === 0)) gaps.push("milestone_without_tests");
  if (!authors.tests) gaps.push("tests_author_unknown");
  else if (authors.code && sameProvider(authors.code, authors.tests)) gaps.push("tests_same_provider");
  return gaps;
}

/** Mandatory competencies nothing in a composition covers, in the graph's order. */
export const uncovered = (mandatory: readonly string[], covered: ReadonlySet<string>): string[] =>
  mandatory.filter((k) => !covered.has(k));

/** The test framework a lab base's unit checks run with (its building block); a base without one has no unit checks. */
export const UNIT_FRAMEWORK: Record<string, string> = { "php-8.4": "phpunit", "python-3.12": "pytest" };

// ── The project path (ADR 0196) ──

/**
 * What is wrong with a project path by the rules: unknown or repeated keys (`structural`), and
 * competencies brought in before what they need, milestones whose competencies no block teaches,
 * mandatory competencies nothing covers (`other`, for the person and the next try).
 */
export function pathProblems(
  plan: {
    basics: readonly string[];
    milestones: readonly { key: string; competencies: readonly string[]; blocks: readonly string[] }[];
    electives: readonly string[];
  },
  competencies: readonly { key: string; requires: readonly string[]; mandatory: boolean }[],
  blocks: readonly { key: string; teaches: readonly string[] }[],
): { structural: string[]; other: string[] } {
  const structural: string[] = [];
  const other: string[] = [];
  const byKey = new Map(competencies.map((c) => [c.key, c]));
  const teaches = new Map(blocks.map((b) => [b.key, b.teaches]));
  const known = (key: string, where: string) =>
    teaches.has(key) ? true : (structural.push(`${where} names the unknown block ${key}`), false);
  const taught = new Set<string>();
  for (const b of plan.basics) if (known(b, "the basics")) for (const c of teaches.get(b)!) taught.add(c);
  const seen = new Set<string>();
  for (const m of plan.milestones) {
    if (seen.has(m.key)) structural.push(`milestone ${m.key} is given twice`);
    seen.add(m.key);
    const own = new Set<string>();
    for (const b of m.blocks) if (known(b, `milestone ${m.key}`)) for (const c of teaches.get(b)!) own.add(c);
    for (const c of m.competencies) {
      const k = byKey.get(c);
      if (!k) {
        structural.push(`milestone ${m.key} names the unknown competency ${c}`);
        continue;
      }
      if (!taught.has(c) && !own.has(c))
        other.push(`milestone ${m.key} brings in ${c}, but none of its blocks teaches it`);
      const missing = k.requires.filter((r) => !taught.has(r) && !m.competencies.includes(r));
      if (missing.length) other.push(`milestone ${m.key} brings in ${c} before ${missing.join(", ")}, which it needs`);
    }
    for (const c of [...own, ...m.competencies]) taught.add(c);
  }
  const offered = new Set(taught);
  for (const b of plan.electives) if (known(b, "the electives")) for (const c of teaches.get(b)!) offered.add(c);
  const uncoveredKeys = competencies.filter((c) => c.mandatory && !offered.has(c.key)).map((c) => c.key);
  if (uncoveredKeys.length)
    other.push(
      `mandatory competencies neither the basics, the milestones nor the electives cover: ${uncoveredKeys.join(", ")}`,
    );
  return { structural, other };
}

/** The project's files after each milestone: lessons 1…n applied in order (whole files written, files deleted). */
export function referenceStates(
  lessons: readonly ({ changes: Record<string, string>; deletes: readonly string[] } | null)[],
): (Record<string, string> | null)[] {
  const files: Record<string, string> = {};
  let broken = false;
  return lessons.map((l) => {
    if (!l || broken) return ((broken = true), null);
    for (const path of l.deletes) delete files[path];
    Object.assign(files, l.changes);
    return { ...files };
  });
}

/** Below this share of the approved explanation's length, a new one counts as thinner. */
const THINNER = 0.8;

/**
 * What a new version lost against the approved one it would replace (ADR 0406, never worse
 * than approved): fewer objectives, examples, exercises, questions, cards, typical
 * mistakes or checked statements, or an explanation much shorter. Each as a short line, none when it
 * holds up. A new reading of its sources must not make a course thinner unnoticed.
 */
export function lostAgainst(draft: KitBlockBody, approved: KitBlockBody): string[] {
  const lost: string[] = [];
  const count = (name: string, a: number, b: number) => {
    if (a < b) lost.push(`${name}: ${b} → ${a}`);
  };
  count("objectives", draft.objectives.length, approved.objectives.length);
  count("examples", draft.examples.length, approved.examples.length);
  count("exercises", draft.exercises.length, approved.exercises.length);
  count("questions", draft.questions.length, approved.questions.length);
  count("flashcards", draft.flashcards.length, approved.flashcards.length);
  count("mistakes", draft.mistakes.length, approved.mistakes.length);
  count("claims", draft.claims.length, approved.claims.length);
  if (approved.explanation.length > 0 && draft.explanation.length < approved.explanation.length * THINNER) {
    lost.push(
      `explanation: ${Math.round((1 - draft.explanation.length / approved.explanation.length) * 100)}% shorter`,
    );
  }
  return lost;
}
