/** Where a block job goes after a check: to a repair, or on past the checks a repair left alone (ADR 0505 part 4). */
import { HttpError } from "../../../errors.js";
import { storedCheck } from "../../checklist-store.js";
import { byRounds, carries, type Finding, keptNotes, MAX_REPAIR_CALLS, MAX_UNIT_ROUNDS } from "../../repair-rounds.js";
import { recordKitCheck, versionView } from "../../store.js";
import type { FactoryHost } from "../host.js";
import { CARRIED } from "../jobs.js";
import type { JobRow, Stage } from "../types.js";

/**
 * The next stage, past the checks a repair left alone (ADR 0505 part 4): a passed check whose parts
 * no repair since changed is recorded again on the text as it is now instead of being made again.
 */
export async function onTo(f: FactoryHost, job: JobRow, next: Stage | null): Promise<Stage | null> {
  const carry = next ? CARRIED[next] : undefined;
  if (!next || !carry || !job.versionId) return next;
  const c = await storedCheck(f.deps.sql, job.versionId, carry.kind);
  if (!c || !carries(c, job.state.edits ?? [], carry.reads)) return next;
  const notes = keptNotes(carry.reads, c.notes);
  await recordKitCheck(f.deps.sql, job.versionId, carry.kind, {
    by: c.by,
    passed: c.passed,
    notes,
    results: c.results,
  });
  await f.note(job, next, `kept from before the repair: ${carry.reads.join(", ")} unchanged`);
  return onTo(f, job, carry.after);
}

export async function version(f: FactoryHost, job: JobRow) {
  if (!job.versionId) throw new HttpError(409, "kit_version_missing", "the job has no version");
  return versionView(f.deps.sql, job.versionId);
}

/**
 * Sends the job to a repair with the findings of units that have rounds left, or on (ADR 0505 part
 * 4): a unit's draft and two corrections are its three rounds, after which its finding is for a
 * person (a review's has had its second opinion). The job's repair calls have a bound of their own.
 */
export async function repairOr(
  f: FactoryHost,
  job: JobRow,
  from: Stage,
  findings: Finding[],
  next: Stage | null,
): Promise<Stage | null> {
  const { repair, spent } = byRounds(findings, job.state.unitRepairs ?? {});
  const units = (list: Finding[]) => [...new Set(list.map((f) => f.unit))];
  if (spent.length)
    await f.note(job, from, `after ${MAX_UNIT_ROUNDS} rounds, for a person: ${units(spent).join(", ")}`);
  if (!repair.length) return onTo(f, job, next);
  if ((job.state.repairs ?? 0) >= MAX_REPAIR_CALLS) {
    await f.note(job, from, `the job's ${MAX_REPAIR_CALLS} repairs are used: ${units(repair).join(", ")} for a person`);
    return onTo(f, job, next);
  }
  const given = repair.slice(0, 30);
  job.state.fix = { from, findings: given.map((f) => f.text), units: units(given) };
  return "repair";
}
