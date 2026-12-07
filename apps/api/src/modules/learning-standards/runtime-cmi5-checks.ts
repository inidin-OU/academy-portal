/**
 * The cmi5 rules a statement of a cmi5 package must keep, as pure checks: each throws the LRS's 400 answer and
 * changes nothing. The statement route runs them in this order.
 */
import { SESSION_EXT } from "../../interop/cmi5.js";
import type { Unit } from "./packages.js";
import { invalid, type Registration, type Session, type StatementInput } from "./runtime-shared.js";

/** What the checks know of a statement: a cmi5 defined statement, about the session's own unit, and its verb. */
export type Cmi5Facts = { defined: boolean | undefined; own: boolean; name: string };

/** Refuses a statement outside its launch's context, and any statement before the session's initialized. */
export function checkCmi5Context(parsed: StatementInput, s: Session, u: Unit, { defined, own, name }: Cmi5Facts) {
  if (
    !parsed.id ||
    !parsed.timestamp ||
    parsed.context?.extensions?.[SESSION_EXT] !== s.id ||
    !parsed.context.contextActivities?.grouping?.some((x) => x.id === u.id)
  )
    throw invalid("cmi5 context does not match launch data");
  if (!s.initializedAt && !(defined && own && name === "initialized")) throw invalid("cmi5 initialized must be first");
}
/** Refuses a defined statement whose verb, result or outcome breaks the cmi5 rules for the session's unit. */
export function checkDefinedVerb(
  parsed: StatementInput,
  s: Session,
  r: Registration,
  u: Unit,
  { own, name }: Cmi5Facts,
) {
  if (!own || !["initialized", "completed", "passed", "failed", "terminated"].includes(name) || s.verbs.includes(name))
    throw invalid("invalid or duplicate cmi5 defined verb");
  checkVerbResult(parsed, name);
  checkOutcome(parsed, s, r, u, name);
}
/** The result a defined verb must carry and the properties it may not. */
function checkVerbResult(parsed: StatementInput, name: string) {
  if (["completed", "passed", "failed", "terminated"].includes(name) && !parsed.result?.duration)
    throw invalid("cmi5 result requires duration");
  if (
    (name === "completed" && parsed.result?.completion !== true) ||
    (name === "passed" && parsed.result?.success !== true) ||
    (name === "failed" && parsed.result?.success !== false)
  )
    throw invalid("cmi5 result contradicts verb");
  if (
    (name !== "completed" && parsed.result?.completion !== undefined) ||
    (!["passed", "failed"].includes(name) && parsed.result?.success !== undefined)
  )
    throw invalid("cmi5 result property is not permitted for this verb");
}
/** One outcome per registration and session, and a pass or fail that agrees with the unit's mastery score. */
function checkOutcome(parsed: StatementInput, s: Session, r: Registration, u: Unit, name: string) {
  const previous = r.progress[u.id] ?? {};
  if (
    (name === "completed" && previous.completed) ||
    (name === "passed" && previous.passed) ||
    (name === "failed" && previous.passed) ||
    (["passed", "failed"].includes(name) && s.verbs.some((v) => v === "passed" || v === "failed"))
  )
    throw invalid("duplicate cmi5 registration outcome");
  const scaled = parsed.result?.score?.scaled;
  if (
    u.masteryScore !== undefined &&
    scaled !== undefined &&
    ((name === "passed" && scaled < u.masteryScore) || (name === "failed" && scaled >= u.masteryScore))
  )
    throw invalid("result contradicts mastery score");
}
