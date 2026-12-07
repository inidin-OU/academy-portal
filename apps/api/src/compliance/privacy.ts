/**
 * A person's data rights in one place: the export of everything held about them (GDPR Art. 15/20) and the
 * erasure (Art. 17). The export's parts and the erasure's steps live in the export-*.ts and erasure-steps.ts files.
 */
import { asSystem, type Sql, type Tx } from "../db/client.js";
import { showTrash } from "../trash/trash.js";
import type { Keyring } from "../crypto/keyring.js";
import type { PersonKeyring } from "../crypto/person-keys.js";
import { exportHrData } from "../hr/privacy.js";
import { PERSONAL_SOURCES } from "../adaptive/mastery.js";
import { profilingOff } from "../policy/person-rights.js";
import { staffEstimateState } from "../modules/job-profiles/staff-estimate.js";
import { PLATFORM_ACCOUNT, type ExportContext } from "./export-common.js";
import { learningStandardsOf, managementOf, rightsOf, trainingRecordsOf } from "./export-records.js";
import { learningOf } from "./export-learning.js";
import { conversationsOf, mentoringOf } from "./export-own-spaces.js";
import { liveOf, membershipsOf, signInOf } from "./export-activity.js";
import {
  eraseLearning,
  eraseOrganisationLinks,
  eraseParticipation,
  erasePersonalAndSignIn,
  type ErasureContext,
  type ErasureReceipt,
} from "./erasure-steps.js";

export { OWN_ONLY, PLATFORM_ACCOUNT } from "./export-common.js";
export { companionExport } from "./companion-export.js";
export type { ErasureReceipt } from "./erasure-steps.js";

/**
 * Everything the platform holds about one person (GDPR Art. 15 / 20: access
 * and portability), as plain JSON. Shared team content they wrote (hub docs,
 * courses) belongs to the organisation and is not included.
 *
 * Run by the person (with their companion key), it holds everything. Run by an administrator of the
 * organisation, the person's own spaces stay out (ADR 0276): their notes, private messages and
 * mentoring, their own learning estimate and the practice an AI judged (ADR 0272), and what the
 * companion keeps (ADR 0138). The person exports those themselves. While the person objects to
 * profiling or restricts evaluation, the staff estimate is withheld from it too (ADR 0301). Of a free
 * learner (a platform account learning at the organisation), the platform account's sign-in and their
 * learner profile stay out as well (ADR 0313).
 */
export async function exportUserData(
  tx: Tx,
  tenantId: string,
  userId: string,
  keyring: Keyring,
  /**
   * The person's own export only, in a transaction acting as them: their conversations with the AI
   * companion, which no one else may read or export (ADR 0138). Left out when an admin runs it.
   */
  companion?: PersonKeyring,
): Promise<Record<string, unknown>> {
  // Read across the person's spaces; what reaches an administrator is decided by the context's flags in the
  // parts, not by row security.
  await asSystem(tx);
  // What the person has in the trash is still stored, so it is in the export too (ADR 0325).
  await showTrash(tx);
  const own = companion !== undefined;
  // Withheld from the organisation while the person objects to profiling or restricts evaluation
  // (ADR 0301); their own export keeps it.
  const withheld = !own && (await profilingOff(tx, userId));
  // Nor does the organisation get it while it doesn't show the learning estimate to staff (ADR 0328).
  const staffOff = !own && (await staffEstimateState(tx, tenantId)) !== "shown";
  const personalSources = [...PERSONAL_SOURCES];
  // A free learner: their sign-in and learner profile are the platform account's, not the organisation's (ADR 0313).
  const platformAccount =
    !own &&
    ((await tx<{ external: boolean }[]>`select external from users where id = ${userId}`)[0]?.external ?? false);
  const [profile] = await tx`
    select id, email, name, first_name, last_name, roles, locale, created_at, last_sign_in_at,
      avatar_key is not null as has_avatar, avatar_public, job_title, department, location,
      employee_number, entry_date, manager_id, employment_source, employment_field_sources, identity_field_sources
    from users where id = ${userId}
  `;
  const [learnerProfile] =
    await tx`select level, interests, background, updated_at from learner_profiles where user_id = ${userId}`;
  const [trainerProfile] =
    await tx`select listed, headline, bio, updated_at from trainer_profiles where user_id = ${userId}`;
  const ctx: ExportContext = {
    tx,
    tenantId,
    userId,
    keyring,
    companion,
    own,
    withheld,
    staffOff,
    platformAccount,
    personalSources,
  };
  // The parts run in this order and their keys keep it: the export's JSON shows them as listed here.
  return {
    exportedAt: new Date().toISOString(),
    format: "academy-user-export/1",
    profile,
    hr: await exportHrData(tx, userId),
    learnerProfile: platformAccount ? PLATFORM_ACCOUNT : (learnerProfile ?? null),
    ...(await trainingRecordsOf(ctx)),
    trainerProfile: trainerProfile ?? null,
    ...(await rightsOf(ctx)),
    learningStandards: await learningStandardsOf(ctx),
    management: await managementOf(ctx),
    learning: await learningOf(ctx),
    ...(await conversationsOf(ctx)),
    live: await liveOf(ctx),
    signIn: await signInOf(ctx),
    ...(await membershipsOf(ctx)),
    mentoring: await mentoringOf(ctx),
  };
}

/** The mentoring workspaces a person belongs to (an erasure removes them, and the files in them). */
export async function mentoringWorkspacesOf(tx: Tx, userId: string): Promise<string[]> {
  await asSystem(tx);
  const rows = await tx<
    { id: string }[]
  >`select id from mentoring_workspaces where mentor_id = ${userId} or mentee_id = ${userId}`;
  return rows.map((r) => r.id);
}

/**
 * Erases a person (GDPR Art. 17). Their own records are deleted; the user
 * row stays, pseudonymised, so content they authored for the organisation
 * (courses, hub documents, sessions they hosted) keeps a valid owner.
 * Runs in one transaction: all or nothing.
 */
export async function eraseUser(tx: Tx, userId: string): Promise<ErasureReceipt> {
  // Erasure reaches private spaces (mentoring) too.
  await asSystem(tx);
  // And what is in the trash (ADR 0325): the person's own items there go with them.
  await showTrash(tx);
  const receipt: ErasureReceipt = {};
  // Serialise with reporting-line changes so an erased person cannot be reassigned as manager.
  await tx`select t.id from tenants t join users u on u.tenant_id = t.id where u.id = ${userId} for update of t`;
  const del = async (table: string, rows: Promise<{ count: number }>) => {
    receipt[table.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())] = (await rows).count;
  };
  const ctx: ErasureContext = { tx, userId, receipt, del };
  // In this order: it fixes the receipt's key order and its counts (a deletion can cascade into a later table).
  await eraseLearning(ctx);
  await eraseParticipation(ctx);
  await eraseOrganisationLinks(ctx);
  await erasePersonalAndSignIn(ctx);
  await tx`
    update users set name = 'Deleted user', first_name = '', last_name = '', identity_field_sources = '{}', email = ${`erased-${userId}@erased.invalid`}, erased_at = now(),
      account_id = null, locale = null, avatar_key = null, avatar_public = false
    where id = ${userId}
  `;
  return receipt;
}

/**
 * Event payloads are written once and never updated by the application, so
 * scrubbing personal data from them needs the table owner. Published copies
 * on the bus age out with stream trimming.
 */
export async function scrubOutbox(sql: Sql, tenantId: string, userId: string): Promise<number> {
  const rows = await sql`
    update outbox set payload = jsonb_set(payload, '{data,email}', '"[erased]"')
    where tenant_id = ${tenantId} and payload->'data'->>'userId' = ${userId} and payload->'data' ? 'email'
  `;
  // Outgoing webhooks keep their deliveries for 35 days (ADR 0033); `person.created` names the address.
  const hooks = await sql`
    update webhook_deliveries set payload = jsonb_set(payload, '{data,email}', '"[erased]"')
    where tenant_id = ${tenantId} and payload->'data'->>'personId' = ${userId} and payload->'data' ? 'email'
  `;
  return rows.count + hooks.count;
}
