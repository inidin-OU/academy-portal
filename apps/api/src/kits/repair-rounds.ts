import { z } from "zod";
import type { KitChecklist } from "@academy/contracts";
import type { UnitResult } from "./unit-review.js";
import { BLOCK_PARTS, type BlockPart, type WriterBody } from "./writer-body.js";

/**
 * Repairs limited by the code, three rounds per unit (ADR 0505 part 4).
 *
 * Every finding of a check belongs to a unit of the block's check list (a section, an example, an
 * exercise, a question) or, where it names none, to a part of the block (mistakes, objectives, a
 * claim). A unit's first round is its draft; it gets at most two repairs, which no new finding and no
 * change of check resets. A repair gets only the open findings of units with rounds left, and the code
 * takes from its answer only those units and the units that use them: anything else it gave back is
 * refused and kept as it was. After the third round a finding goes to a decision: a second opinion
 * where it is a matter of judgement (the review), a person where something is missing.
 */

/** A unit's draft and its two corrections. */
export const MAX_UNIT_ROUNDS = 3;
export const MAX_UNIT_REPAIRS = MAX_UNIT_ROUNDS - 1;
/** A bound on a job's repair calls, whatever its units: a safety net, not a round count. */
export const MAX_REPAIR_CALLS = 6;

/** A finding with the unit (or part) it belongs to. */
export interface Finding {
  unit: string;
  text: string;
}

/** The block's parts that hold units by key, as the writer gives them. */
const KEYED_PARTS = ["sections", "examples", "exercises", "questions", "claims"] as const;
type KeyedPart = (typeof KEYED_PARTS)[number];
/** The parts without keys: a finding names them by the part. */
const WHOLE_PARTS: readonly BlockPart[] = ["objectives", "mistakes", "flashcards", "script"];

/** The unit a run's result key names: `example:hello`, `exercise:sum:t1` → `hello`, `sum`. */
export const runUnit = (key: string): string => key.split(":")[1] ?? key;

/** The unit a copy finding's part names: `exercise:sum` → `sum`; `explanation` → the sections; else the part. */
export const copyUnit = (part: string): string =>
  part.includes(":") ? runUnit(part) : part === "explanation" ? "sections" : part;

/** A finding in the code that names no unit: the examples and exercises may change. */
export const CODE = "code";

/** The keys of the check list a text names as a word, in the order listed. */
export function unitsNamed(text: string, list: KitChecklist | null): string[] {
  if (!list) return [];
  return list.units
    .map((u) => u.key)
    .filter((k) =>
      new RegExp(`(^|[^A-Za-z0-9_-])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z0-9_-])`).test(text),
    );
}

/** A claim's unit: the one it names, else the claim itself. */
export const claimUnit = (claim: { key: string; unit?: string }): string => claim.unit || `claim:${claim.key}`;

/** The findings whose units have rounds left, and those whose units used theirs. */
export function byRounds(findings: readonly Finding[], used: Readonly<Record<string, number>>) {
  const repair: Finding[] = [];
  const spent: Finding[] = [];
  for (const f of findings) ((used[f.unit] ?? 0) >= MAX_UNIT_REPAIRS ? spent : repair).push(f);
  return { repair, spent };
}

/** The rounds counted after a repair: one more for every unit it was given. */
export function countRounds(used: Readonly<Record<string, number>>, units: readonly string[]): Record<string, number> {
  const out = { ...used };
  for (const u of new Set(units)) out[u] = (out[u] ?? 0) + 1;
  return out;
}

/** What a repair may change. */
export interface RepairLimit {
  /** Units by key: a section, an example, an exercise, a question, and the claims that belong to them. */
  units: Set<string>;
  /** Claims by key, where a finding names the claim itself. */
  claims: Set<string>;
  /** Whole parts: one without keys, or a list a finding names as a whole ("the questions"). */
  parts: Set<BlockPart>;
  /** Units the block didn't have yet may be added (a missing unit, or a finding on the block as a whole). */
  added: boolean;
}

/**
 * What a repair may change: the units of its findings, the units that use them (an exercise that uses
 * an example's file), the claims that belong to them, and the parts named. A finding on the block as
 * a whole (`_whole`) allows the units its text names, new units and the objectives.
 */
export function repairLimit(findings: readonly Finding[], list: KitChecklist | null): RepairLimit {
  const limit: RepairLimit = { units: new Set(), claims: new Set(), parts: new Set(), added: false };
  for (const f of findings) {
    if (f.unit === "_whole") {
      limit.added = true;
      limit.parts.add("objectives");
      for (const k of unitsNamed(f.text, list)) limit.units.add(k);
    } else if (f.unit.startsWith("claim:")) limit.claims.add(f.unit.slice("claim:".length));
    else if (f.unit === CODE) ["examples", "exercises"].forEach((p) => limit.parts.add(p as BlockPart));
    else if ([...WHOLE_PARTS, ...KEYED_PARTS].includes(f.unit as BlockPart)) limit.parts.add(f.unit as BlockPart);
    else limit.units.add(f.unit);
  }
  // The units that use a unit being changed may need to follow it; a unit not in the block yet is written under its key.
  // A copy: the units added here are not walked again (one step of dependents).
  for (const key of Array.from(limit.units)) for (const d of dependents(list, key)) limit.units.add(d);
  return limit;
}

/** The units that use a unit, directly or through others. */
function dependents(list: KitChecklist | null, key: string): string[] {
  const out = new Set<string>();
  const walk = (k: string) => {
    for (const u of list?.units ?? []) {
      if (!u.dependsOn.includes(k) || out.has(u.key)) continue;
      out.add(u.key);
      walk(u.key);
    }
  };
  walk(key);
  return [...out];
}

type Keyed = { key: string; unit?: string };
/** A value as compared: keys in order; an empty list, null and a missing field alike. A repair's answer and the stored block differ in such form only. */
const canonical = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(canonical);
  if (!v || typeof v !== "object") return v;
  const kept = Object.entries(v).filter(([, x]) => x !== undefined && x !== null && !(Array.isArray(x) && !x.length));
  return Object.fromEntries(kept.sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canonical(x)]));
};
const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/** Whether a keyed item may change: a unit allowed, or a claim of one, or a claim named itself. */
function mayChange(part: KeyedPart, item: Keyed, limit: RepairLimit): boolean {
  if (limit.parts.has(part)) return true;
  if (part === "claims") return limit.claims.has(item.key) || (!!item.unit && limit.units.has(item.unit));
  return limit.units.has(item.key);
}

/**
 * One keyed part of the repaired block: the repair's items where they may change, the earlier ones
 * where they may not (in their place), new items only where allowed. Says what it kept.
 */
function limitList<T extends Keyed>(
  part: KeyedPart,
  before: T[],
  after: T[],
  limit: RepairLimit,
  refused: string[],
): T[] {
  const old = new Map(before.map((x) => [x.key, x]));
  const out: T[] = [];
  for (const item of after) {
    const was = old.get(item.key);
    if (was) {
      const ok = mayChange(part, was, limit) && (part !== "claims" || mayChange(part, item, limit));
      out.push(ok ? item : was);
      if (!ok && !same(item, was)) refused.push(`${part} ${item.key}`);
    } else if (limit.added || mayChange(part, item, limit)) out.push(item);
    else refused.push(`${part} ${item.key} (new)`);
  }
  const given = new Set(after.map((x) => x.key));
  before.forEach((was, i) => {
    if (given.has(was.key) || mayChange(part, was, limit)) return;
    out.splice(Math.min(i, out.length), 0, was);
    refused.push(`${part} ${was.key} (dropped)`);
  });
  return out;
}

/**
 * The repaired block held to its limit: what the repair may change comes from its answer, everything
 * else stays as it was. `refused` names what it changed beyond its findings, for the job's log.
 */
export function limitRepair(
  before: WriterBody,
  after: WriterBody,
  limit: RepairLimit,
): { body: WriterBody; refused: string[] } {
  const refused: string[] = [];
  const body: WriterBody = { ...after };
  for (const part of KEYED_PARTS) {
    (body as Record<KeyedPart, Keyed[]>)[part] = limitList(
      part,
      before[part] as Keyed[],
      after[part] as Keyed[],
      limit,
      refused,
    );
  }
  for (const part of WHOLE_PARTS) {
    if (limit.parts.has(part) || same(before[part], after[part])) continue;
    (body as Record<string, unknown>)[part] = before[part];
    refused.push(part);
  }
  // The pages a claim rests on follow the claims a repair may change.
  if (!limit.claims.size && !limit.units.size && !limit.added && !same(before.sources, after.sources)) {
    body.sources = before.sources;
    refused.push("sources");
  }
  return { body, refused };
}

/** What a repair is told it may change, so it knows before the code holds it to it. */
export function limitText(limit: RepairLimit): string {
  const may = [
    ...[...limit.units].map((k) => `the unit ${k}`),
    ...[...limit.claims].map((k) => `the claim ${k}`),
    ...[...limit.parts].map((p) => `the ${p}`),
    ...(limit.added ? ["new units for the block as a whole"] : []),
  ];
  return `

You may change only ${may.join(", ") || "nothing listed"}, and the claims that belong to these units. Anything else you give back is refused and stays as it was.`;
}

/** The parts a repair changed, compared with the block before it. */
export const partsChanged = (before: WriterBody, after: WriterBody): BlockPart[] =>
  BLOCK_PARTS.filter((p) => !same(before[p], after[p]));

// ── Checks a repair left alone ──

/**
 * Whether a passed check can be carried over the repairs since it was made (ADR 0505 part 4): it was
 * made on the text of one of them, and none since changed a part it reads.
 */
export function carries(
  check: { passed: boolean; bodyHash: string } | null,
  edits: readonly { from: string; parts: readonly BlockPart[] }[],
  reads: readonly BlockPart[],
): boolean {
  const since = check?.passed ? edits.findIndex((e) => e.from === check.bodyHash) : -1;
  return since >= 0 && !edits.slice(since).some((e) => e.parts.some((p) => reads.includes(p)));
}

/** A carried check's notes: said once that it was kept. */
export const keptNotes = (reads: readonly BlockPart[], notes: string): string =>
  (notes.startsWith("Kept: ") ? notes : `Kept: ${reads.join(", ")} unchanged since it was made. ${notes}`).slice(
    0,
    2000,
  );

// ── The decision after three rounds ──

/** What the second opinion gives back: per unit whether the finding holds. */
export const SecondOpinion = z.object({
  results: z.array(
    z.object({
      unit: z.string().describe("The unit's key, as listed"),
      verdict: z.enum(["holds", "does_not_hold"]),
      reason: z.string().describe("Why, in one or two sentences"),
    }),
  ),
});

export const SECOND_OPINION_SYSTEM =
  "You give a second opinion on findings a reviewer kept making on units of a teaching block after three rounds of repairs. For each unit: holds when the finding is right and serious (wrong, missing for a criterion, or misleading); does_not_hold when the unit as it is meets its criteria and the finding is a matter of taste, depth or wording. Judge the unit as it is now, not the repairs. A finding that holds goes to a person.";

/** The prompt: each unit with its criteria, the finding and its content now. */
export function secondOpinionPrompt(
  units: readonly { key: string; kind: string; title: string; criteria: string[] }[],
  findings: ReadonlyMap<string, { problem: string; fix: string }>,
  contents: ReadonlyMap<string, string>,
): string {
  return units
    .map((u) => {
      const f = findings.get(u.key);
      return `### ${u.kind} ${u.key}: ${u.title}\nCriteria: ${u.criteria.join("; ")}\nFinding: ${f?.problem ?? ""} Fix asked: ${f?.fix ?? ""}\nContent: ${contents.get(u.key) ?? "(not in the block)"}`;
    })
    .join("\n\n");
}

/**
 * The review's latest results with the second opinions laid over them: a finding a second opinion
 * found not to hold, on the unit's text as it is now, counts as passed.
 */
export function withOpinions(
  latest: Map<string, UnitResult>,
  opinions: ReadonlyMap<string, UnitResult>,
  prints: ReadonlyMap<string, string>,
): Map<string, UnitResult> {
  for (const [key, o] of opinions)
    if (o.status === "passed" && o.fingerprint === prints.get(key) && latest.get(key)?.status === "failed")
      latest.set(key, { ...o, problem: `${o.problem} (does not hold, second opinion: ${o.reason})`.slice(0, 2000) });
  return latest;
}

/** The failed units that used their rounds and have no second opinion on their text as it is now. */
export function dueOpinions(
  latest: ReadonlyMap<string, UnitResult>,
  opinions: ReadonlyMap<string, UnitResult>,
  prints: ReadonlyMap<string, string>,
  used: Readonly<Record<string, number>>,
): string[] {
  return [...latest.values()]
    .filter((r) => r.status === "failed" && (used[r.unitKey] ?? 0) >= MAX_UNIT_REPAIRS)
    .filter((r) => opinions.get(r.unitKey)?.fingerprint !== prints.get(r.unitKey))
    .map((r) => r.unitKey);
}
