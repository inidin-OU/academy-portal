/**
 * The person's own rights over the processing of their data (ADR 0293, 0297): restriction (Art. 18
 * GDPR) and objection to profiling (Art. 21). Both are set on the account, which is the person.
 *
 * A restriction names the purposes it covers (RESTRICTION_PURPOSES, all by default). Where a
 * controller processes, it counts for those purposes less the exceptions that controller recorded
 * under Art. 18(2), and not at all once that controller's announced lifting is in effect (Art.
 * 18(3)). The controller is the organisation for a membership's processing in it, and the platform
 * for an account's own processing (a session without a membership, the Pro report). LMS-created
 * people have no account and so no restriction. Nothing is exempt by default: each purpose stops
 * its processing in its central places.
 *
 * - ai: `blockFor` (policy/learner.ts) refuses the personal uses, including dictation and reading
 *   aloud; the companion and practice refuse; the companion's background work skips the person.
 * - evaluation: `person_profiling_off` (also an objection): no mastery estimate, no adaptive path,
 *   no analytics, job-profile estimates or recommendations; video watching is not recorded; no Pro report.
 * - reminders: no required-training reminders or escalations about them, no companion reminders or
 *   news mail, no automation-rule mails about them, no Pro report.
 * - coursework: no progress, attempts, hand-ins or grading of theirs; speaking recordings not kept.
 * - communications: they send no messages or questions; no email tells them of a message.
 */
import type { PersonRightsState, RestrictionGround, RestrictionPurpose } from "@academy/contracts";
import { RESTRICTION_PURPOSES } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";

/** The person's stored rights: restriction (when, on which ground, for which purposes) and objection to profiling. */
export interface RightsRow {
  restrictedAt: Date | null;
  restrictionGround: RestrictionGround | null;
  restrictionPurposes: RestrictionPurpose[] | null;
  profilingObjectedAt: Date | null;
}

/** An account's stored rights, or null when it never used them. */
export async function rightsOfAccount(sql: Sql | Tx, accountId: string): Promise<RightsRow | null> {
  const [r] = await sql<
    RightsRow[]
  >`select restricted_at, restriction_ground, restriction_purposes, profiling_objected_at from person_rights where account_id = ${accountId}`;
  return r ?? null;
}

/** In the order of RESTRICTION_PURPOSES, known ones only. */
export const ordered = (list: readonly string[]): RestrictionPurpose[] =>
  RESTRICTION_PURPOSES.filter((p) => list.includes(p));

/** The purposes restricted for a membership's processing in its organisation. */
export async function purposesOfUser(sql: Sql | Tx, userId: string): Promise<RestrictionPurpose[]> {
  const [r] = await sql<{ p: string[] }[]>`select person_restricted_purposes(${userId}) as p`;
  return ordered(r?.p ?? []);
}

/** The purposes restricted for the account's own processing, where the platform is the controller. */
export async function purposesOfAccount(sql: Sql | Tx, accountId: string): Promise<RestrictionPurpose[]> {
  const [r] = await sql<{ p: string[] }[]>`select restriction_purposes_in(${accountId}, null) as p`;
  return ordered(r?.p ?? []);
}

/**
 * For a learner-policy subject: an account where its organisation processes (an organisation's own
 * account), or where the platform does (a platform account, also when it learns at an organisation:
 * its AI is the platform's); an LMS-created user has no account and so no restriction.
 */
export async function purposesOf(
  sql: Sql | Tx,
  subject: { accountId: string | null; userId: string | null; tenantId: string | null },
): Promise<RestrictionPurpose[]> {
  if (subject.accountId) {
    const [r] = await sql<
      { p: string[] }[]
    >`select restriction_purposes_in(${subject.accountId}, ${subject.tenantId}) as p`;
    return ordered(r?.p ?? []);
  }
  if (subject.userId) return purposesOfUser(sql, subject.userId);
  return [];
}

/** Whether this purpose is restricted for a membership. */
export async function restricts(sql: Sql | Tx, userId: string, purpose: RestrictionPurpose): Promise<boolean> {
  const [r] = await sql<{ on: boolean }[]>`select person_restricts(${userId}, ${purpose}) as on`;
  return r?.on ?? false;
}

/** Whether this purpose is restricted for the account's own processing (the platform's). */
export async function accountRestricts(
  sql: Sql | Tx,
  accountId: string,
  purpose: RestrictionPurpose,
): Promise<boolean> {
  return (await purposesOfAccount(sql, accountId)).includes(purpose);
}

/** Whether the person of a session restricted this purpose: its membership, or its account without one. */
export async function sessionRestricts(
  sql: Sql | Tx,
  user: { sub: string; kind?: "account" },
  purpose: RestrictionPurpose,
): Promise<boolean> {
  return user.kind === "account" ? accountRestricts(sql, user.sub, purpose) : restricts(sql, user.sub, purpose);
}

/** The error for the person's own request that a restricted purpose stops. */
export const restrictedError = (purpose: RestrictionPurpose) =>
  new HttpError(
    403,
    "processing_restricted",
    "you restricted the processing of your data for this; change it under My account → My data, or ask for an exception",
    { purpose },
  );

/** Throws when the person of the session restricted this purpose. */
export async function requireUnrestricted(
  sql: Sql | Tx,
  user: { sub: string; kind?: "account" },
  purpose: RestrictionPurpose,
): Promise<void> {
  if (await sessionRestricts(sql, user, purpose)) throw restrictedError(purpose);
}

/** The error for staff acting on a person whose restriction stops it (they learn no more than that). */
export const personRestrictedError = (purpose: RestrictionPurpose) =>
  new HttpError(
    409,
    "person_processing_restricted",
    "this person's data can't be processed for this at the moment; your organisation's administrators can tell you more",
    { purpose },
  );

/** Whether nothing may be evaluated or profiled about this membership's person (objection, or restricted evaluation). */
export async function profilingOff(sql: Sql | Tx, userId: string): Promise<boolean> {
  const [r] = await sql<{ off: boolean }[]>`select person_profiling_off(${userId}) as off`;
  return r?.off ?? false;
}

/** The state the organisation's administrators see for a membership (the badge). */
export async function rightsOfUser(sql: Sql | Tx, userId: string): Promise<PersonRightsState> {
  const [r] = await sql<{ restricted: boolean; profilingObjected: boolean }[]>`
    select cardinality(person_restricted_purposes(${userId})) > 0 as restricted, person_profiling_off(${userId}) as profiling_objected`;
  return r ?? { restricted: false, profilingObjected: false };
}

/**
 * What stands in for an estimate of a person who objected to profiling or restricted evaluation,
 * wherever others would read it (ADR 0301): "not available", never a zero or a low value that reads
 * as poor performance. It holds for every reader of `mastery` and of what is inferred from it, by
 * `person_profiling_off` at the time of reading, so the old estimates are withheld at once and
 * come back only when the objection is withdrawn or the restriction of evaluation ends:
 * - the organisation's export (`organisation/export.ts`: `staff_p_mastery` marked) and an
 *   administrator's export of the person (`compliance/privacy.ts`, its learning part in
 *   `compliance/export-learning.ts`);
 * - course analytics (the person is left out entirely), skill development and the skill matrix
 *   (`job-profiles/repo.ts`: `learningEstimateWithheld`);
 * - recommendations: the companion's radar, mentors by weak skills, the AI mentor's practice focus;
 * - recalculations: the adaptive path (`planForCourse`), BKT steps (`recordEvidence`) and the
 *   fitting of the organisation's model parameters (`fitTenantSkills`).
 * The person's own view and own export keep their data. The values are not deleted (Art. 17(1)(c)
 * is open, ADR 0301).
 */
export const ESTIMATE_WITHHELD =
  "not available: the person objected to the evaluation of their learning, or restricted it";

/** Of these memberships, the ones whose person objected to profiling or restricted evaluation. */
export async function profilingOffAmong(sql: Sql | Tx, userIds: string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const rows = await sql<
    { id: string }[]
  >`select u.id from users u where u.id in ${sql(userIds)} and person_profiling_off(u.id)`;
  return new Set(rows.map((r) => r.id));
}
