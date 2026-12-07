import { createHash } from "node:crypto";
import { z } from "zod";
import type { KitAuthor, KitBlockBody, KitChecklist, KitChecklistUnit, KitUnitResultView } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { splitSections } from "./units.js";

/**
 * The review per unit (ADR 0505 part 3). The reviewer gives an explicit result for every unit it is
 * shown: passed, failed (the problem, why, the whole fix and the criterion that shows it is fixed) or
 * cannot_check (something is missing that no text can give: a screenshot, a source, a tool). A unit it
 * gives nothing for is unchecked, never passed. Every result is kept with the unit's fingerprint: the
 * unit's text, the texts of the units it uses, its criteria and these rules. While that stays the same,
 * a passed unit isn't reviewed again; a later round reviews only units that changed or haven't passed.
 * The block as a whole (`_whole`: every competency covered, the parts fit together) is reviewed in the
 * first round and again only when the list of units or its checks of the whole change.
 */

export const WHOLE = "_whole";
/** Changes with the review's rules: results made under other rules are reviewed again. */
export const REVIEW_RULES = "units-1";

/** Each unit's content as the reviewer reads it, by key (a media unit has none). */
export function unitContents(body: KitBlockBody, list: KitChecklist): Map<string, string> {
  const out = new Map<string, string>();
  const sections = new Map(splitSections(body.explanation, list.sections).map((s) => [s.key, s]));
  for (const u of list.units) {
    const item =
      u.kind === "section"
        ? sections.get(u.key)
        : u.kind === "example"
          ? body.examples.find((e) => e.key === u.key)
          : u.kind === "exercise"
            ? body.exercises.find((e) => e.key === u.key)
            : u.kind === "question"
              ? body.questions.find((q) => q.key === u.key)
              : undefined;
    if (item) out.set(u.key, JSON.stringify(item));
  }
  return out;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);

/** Every unit's fingerprint, and the whole block's: what a result is bound to. */
export function fingerprints(list: KitChecklist, contents: Map<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const u of list.units) {
    const uses = u.dependsOn.map((d) => `${d}=${contents.get(d) ?? ""}`).join("|");
    out.set(u.key, sha([REVIEW_RULES, u.task, ...u.criteria, contents.get(u.key) ?? "", uses].join("\n")));
  }
  out.set(WHOLE, sha([REVIEW_RULES, ...list.whole, ...list.units.map((u) => `${u.kind}:${u.key}`)].join("\n")));
  return out;
}

/** A stored result, the latest of its unit. */
export interface UnitResult {
  unitKey: string;
  status: "passed" | "failed" | "cannot_check" | "unchecked";
  problem: string;
  reason: string;
  fix: string;
  criterion: string;
  fingerprint: string;
  round: number;
}

/** The units a round reviews: those without a passed result on their text as it is now. */
export function dueUnits(list: KitChecklist, prints: Map<string, string>, latest: Map<string, UnitResult>) {
  const fresh = (key: string) =>
    latest.get(key)?.status === "passed" && latest.get(key)?.fingerprint === prints.get(key);
  return {
    units: list.units.filter((u) => u.kind !== "media" && !fresh(u.key)),
    whole: !fresh(WHOLE),
  };
}

/** What the reviewer gives back. */
export const UnitReview = z.object({
  results: z.array(
    z.object({
      unit: z.string().describe("The unit's key, as listed"),
      status: z.enum(["passed", "failed", "cannot_check"]),
      problem: z.string().describe("What is wrong or missing; empty when passed"),
      reason: z.string().describe("Why it is wrong: what a learner would get wrong; empty when passed"),
      fix: z.string().describe("The whole fix, concrete enough to apply; empty when passed"),
      criterion: z
        .string()
        .describe("The acceptance criterion that shows it is fixed, one of the unit's or a sharper one"),
    }),
  ),
  notes: z.string().describe("Low points (style, polish) and what you saw that was fixed"),
});

/** The reviewer's rules for units. */
export const REVIEW_UNITS = [
  "Give exactly one result for every unit listed under 'To review', by its key: passed, failed or cannot_check. A unit you give nothing for counts as not reviewed.",
  "failed only for what is serious: wrong (a fact, a version, code, an output, a command), missing for a criterion or a competency, or misleading. Give the problem, why it matters, the whole fix and the criterion that shows it is fixed. Style, more depth or other wording are notes, not failures.",
  "cannot_check when the unit needs something no text can give, or you can't judge it from what you see: a screenshot, a dated source for a version, a tool's output. Say what is missing in the problem.",
  "Units under 'For context' have passed and are only there so you see what the others use: give no result for them.",
  "Where a unit's earlier finding is shown, check first that it is fixed; then hold the unit to the same criteria as before.",
].join(" ");

/** The round's prompt: the units to review with their criteria and earlier findings, the units they use for context. */
export function reviewPrompt(
  list: KitChecklist,
  contents: Map<string, string>,
  due: { units: KitChecklistUnit[]; whole: boolean },
  latest: Map<string, UnitResult>,
): string {
  const dueKeys = new Set(due.units.map((u) => u.key));
  const context = [...new Set(due.units.flatMap((u) => u.dependsOn))].filter((k) => !dueKeys.has(k) && contents.has(k));
  const earlier = (key: string) => {
    const r = latest.get(key);
    return r && r.status !== "passed" && r.problem ? `\nEarlier finding: ${r.problem} Fix asked: ${r.fix}` : "";
  };
  return [
    "To review:",
    ...due.units.map(
      (u) =>
        `\n### ${u.kind} ${u.key}: ${u.title}\nTask: ${u.task}\nCriteria: ${u.criteria.join("; ")}${u.proofs.length ? `\nProofs: ${u.proofs.join("; ")}` : ""}${earlier(u.key)}\nContent: ${contents.get(u.key) ?? "(not in the block)"}`,
    ),
    ...(due.whole
      ? [
          `\n### block ${WHOLE}: the block as a whole\nCriteria: ${[...list.whole, "every competency of the block is served by its units", "explanation, examples and exercises fit together"].join("; ")}${earlier(WHOLE)}\nUnits: ${list.units.map((u) => `${u.kind} ${u.key} (${u.title})`).join(", ")}`,
        ]
      : []),
    ...(context.length ? ["\nFor context (no result):", ...context.map((k) => `\n### ${k}\n${contents.get(k)}`)] : []),
  ].join("\n");
}

/** The units the round asked for, with the reviewer's result or unchecked; results for other keys are dropped. */
export function roundResults(
  asked: string[],
  out: z.infer<typeof UnitReview>,
): Omit<UnitResult, "fingerprint" | "round">[] {
  const given = new Map(out.results.map((r) => [r.unit.trim(), r]));
  return asked.map((key) => {
    const r = given.get(key);
    if (!r) return { unitKey: key, status: "unchecked", problem: "", reason: "", fix: "", criterion: "" };
    const cut = (s: string) => s.trim().slice(0, 2000);
    return {
      unitKey: key,
      status: r.status,
      problem: cut(r.problem),
      reason: cut(r.reason),
      fix: cut(r.fix),
      criterion: cut(r.criterion),
    };
  });
}

/** A failed unit as the repair gets it: what, why, the whole fix and how a checker sees it is done. */
export const findingOf = (u: { kind: string; key: string } | undefined, r: UnitResult): string =>
  `${u ? `${u.kind} ${u.key}` : r.unitKey}: ${r.problem} Why: ${r.reason} Fix: ${r.fix} Done when: ${r.criterion}`.slice(
    0,
    3000,
  );

// ── The store ──

export async function saveUnitResults(
  sql: Sql,
  versionId: string,
  check: string,
  rows: UnitResult[],
  by: KitAuthor | null,
): Promise<void> {
  for (const r of rows)
    await sql`
      insert into kit_unit_results (version_id, unit_key, check_kind, status, problem, reason, fix, criterion, fingerprint, round, by_model)
      values (${versionId}, ${r.unitKey}, ${check}, ${r.status}, ${r.problem}, ${r.reason}, ${r.fix}, ${r.criterion}, ${r.fingerprint}, ${r.round}, ${by ? sql.json(by as never) : null})
    `;
}

/** The latest result of every unit of a version for a check. */
export async function latestUnitResults(sql: Sql, versionId: string, check: string): Promise<Map<string, UnitResult>> {
  const rows = await sql<UnitResult[]>`
    select distinct on (unit_key) unit_key, status, problem, reason, fix, criterion, fingerprint, round
    from kit_unit_results where version_id = ${versionId} and check_kind = ${check}
    order by unit_key, created_at desc, round desc
  `;
  return new Map(rows.map((r) => [r.unitKey, r]));
}

/** Every result of a version, newest first, for the version view. */
export async function unitResultViews(sql: Sql, versionId: string): Promise<KitUnitResultView[]> {
  const rows = await sql<(UnitResult & { checkKind: string; byModel: KitAuthor | null; createdAt: Date })[]>`
    select unit_key, check_kind, status, problem, reason, fix, criterion, fingerprint, round, by_model, created_at
    from kit_unit_results where version_id = ${versionId} order by created_at desc, round desc limit 500
  `;
  return rows.map((r) => ({
    unit: r.unitKey,
    check: r.checkKind,
    status: r.status,
    problem: r.problem,
    reason: r.reason,
    fix: r.fix,
    criterion: r.criterion,
    round: r.round,
    by: r.byModel,
    at: r.createdAt.toISOString(),
  }));
}
