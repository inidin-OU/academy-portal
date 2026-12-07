/** What the platform's jobs share: their shapes, the people they act on, notices, logs and refusals. */
import type { Redis } from "ioredis";
import type { KnowledgeIntake } from "../../knowledge/intake.js";
import type { PlatformKms } from "../../crypto/kms.js";
import { z } from "zod";
import { type Locale } from "@academy/contracts";
import { type Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import type { Config } from "../../config.js";
import type { Mailer } from "../../mail/mailer.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import type { CollabServer } from "../../collab/server.js";
import type { ObjectStore } from "../../storage/store.js";
import type { ProxyFallback } from "../../commons/fetch.js";
import { siteNameOf } from "../../auth/invitations.js";
import { renderMail, supportExceptionReference, supportTicketReference } from "../../mail/templates.js";
import { ticketCall } from "../../modules/tickets/console.js";
import type { KnowledgeProviders } from "../../commons/providers.js";
import type { CellDirectory } from "../../cells/directory.js";
import type { Keyring } from "../../crypto/keyring.js";
import { mailTimeIn, userZoneSql, zoneOfMember } from "../../time/recipient.js";
import { PlatformDecisionRefused } from "../../community/platform-decisions.js";

export interface PlatformJobDeps {
  sql: Sql;
  redis: Redis;
  mailer: Mailer;
  config: Config;
  identities: IdentityDirectory;
  /** Where organisations live; new ones here (ADR 0269). */
  directory: CellDirectory;
  collab: CollabServer;
  store: ObjectStore;
  /** Opens the organisations' keys: their providers' keys for an erasure, the consent register (ADR 0315). */
  keyring: Keyring;
  /** Removes a lab project's saved states from the object store. */
  forgetLabProject: (projectId: string) => Promise<void>;
  /** The platform's proxy for shops that block the server's address (ADR 0207). */
  materialsProxy?: ProxyFallback;
  /** The course factory's knowledge providers (ADR 0232), asked through the guarded fetch. */
  knowledgeProviders: KnowledgeProviders;
  /** Reads the platform's own files for the course factory (ADR 0404); without it, such jobs are refused. */
  intake?: KnowledgeIntake;
  /** Seals what was read from them with the platform key. */
  kms?: PlatformKms;
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
  pollMs?: number;
}

export interface PlatformJob {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  blob: Buffer | null;
  requestedBy: string;
}

export type Outcome = Record<string, unknown>;

/** A job that can't be done: its code goes into `error`, the sentence into `error_detail`. */

export class JobRefused extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** A job left running this long was interrupted (the portal stopped); it fails rather than run twice. */
export const LOCK = "10 minutes";
/** Kinds that may take longer: a payout run asks a provider once per organisation. */
export const LONG: Record<string, string> = { payout_run_release: "2 hours", erase_organisation: "1 hour" };
/** Finished jobs are kept this long for the console to read, then deleted. */
export const KEEP = "90 days";

// ── Whom a job is about ─────────────────────────────────────────────────

/**
 * The number of the platform's support ticket the console's team works on, if there is one (ADR 0305):
 * the person's notice names it.
 */
export const Ticket = z.number().int().positive().max(2_147_483_647).optional();
/**
 * The organisation's instruction for support acting on one of its people (ADR 0433,
 * GDPR Art. 28(3)(a)): the number of an open ticket that one of its global administrators
 * opened in the platform's queue, or, when the organisation has no administrator to reach, a note
 * on how support checked it may act.
 */
export const Instruction = z.union([
  z.object({ ticket: z.number().int().positive().max(2_147_483_647) }).strict(),
  z.object({ exception: z.literal("no_reachable_admin"), verification: z.string().trim().min(30).max(2000) }).strict(),
]);
export type Instruction = z.output<typeof Instruction>;
/** A membership (`users.id`, what the console's people search shows) or an account without one (a free learner). */
export const Person = z.union([
  z.object({ userId: z.uuid(), ticket: Ticket, instruction: Instruction.optional() }).strict(),
  z.object({ accountId: z.uuid(), ticket: Ticket }).strict(),
]);
export const Membership = z.object({ userId: z.uuid(), ticket: Ticket, instruction: Instruction.optional() }).strict();

export interface Found {
  userId: string | null;
  tenantId: string | null;
  accountId: string | null;
  email: string;
  name: string;
  locale: Locale | null;
  erased: boolean;
  /** Never signed in and has no password: a new invitation rather than a reset. */
  invited: boolean;
  hasPassword: boolean;
}

/**
 * The person a support job acts on. The platform's team are the console's people and have no portal
 * account (ADR 0450), so every account here is a customer's (the console checks that on its side).
 */
export const personOf = (sql: Sql, who: z.output<typeof Person>): Promise<Found> => lookUp(sql, who);

export async function lookUp(sql: Sql, who: z.output<typeof Person>): Promise<Found> {
  if ("userId" in who) {
    const [p] = await sql<Found[]>`
      select u.id as user_id, u.tenant_id, u.account_id, u.email, u.name, u.locale, u.erased_at is not null as erased,
        coalesce((select a.password_hash is not null from accounts a where a.id = u.account_id), false) as has_password,
        u.last_sign_in_at is null as invited
      from users u where u.id = ${who.userId}`;
    if (!p) throw new JobRefused("not_found", "no such person");
    p.invited = p.invited && !p.hasPassword;
    return p;
  }
  const [a] = await sql<Found[]>`
    select null::uuid as user_id, null::uuid as tenant_id, a.id as account_id, a.email, a.name, a.locale, false as erased,
      a.password_hash is not null as has_password, false as invited
    from accounts a where a.id = ${who.accountId}`;
  if (!a) throw new JobRefused("not_found", "no such account");
  return a;
}

/**
 * The organisation's instruction, checked, for support acting on one of its members (ADR 0433); null
 * for an account of the platform's own (a free learner), where the platform is the controller. A
 * ticket counts when it is open, in the platform's queue, of this organisation and opened by one of
 * its active global administrators (or a contact for instructions named in the data processing
 * agreement, once there are any).
 */
export async function instructed(
  sql: Sql,
  p: Found,
  instruction: Instruction | undefined,
): Promise<Instruction | null> {
  if (!p.tenantId) return null;
  if (!instruction)
    throw new JobRefused(
      "instruction_required",
      "acting on a member of an organisation needs its instruction: a ticket from one of its global administrators, or a note why none can be reached",
    );
  if ("exception" in instruction) return instruction;
  const ticket = await ticketCall<{ reporterUserId: string | null; status: string } | null>(
    sql,
    "ticket_instruction",
    p.tenantId,
    instruction.ticket,
  );
  const [t] =
    ticket?.reporterUserId && !["resolved", "closed"].includes(ticket.status)
      ? await sql`select 1 from users u where u.id = ${ticket.reporterUserId} and u.tenant_id = ${p.tenantId} and 'global_admin' = any(u.roles)
        and u.erased_at is null and u.suspended_at is null`
      : [];
  if (!t)
    throw new JobRefused(
      "instruction_invalid",
      "the ticket must be open, in the platform's queue, and opened by a global administrator of this organisation",
    );
  return instruction;
}

export type AdminNotice =
  "two_factor_reset" | "sign_in_unlocked" | "signed_out" | "membership_removed" | "access_link_emailed" | "owner_set";

/**
 * Tells the organisation's global administrators what support did to one of their people, on whose
 * instruction (ADR 0433): the organisation is the controller and sees every such step. Best effort,
 * after the step; the person is told on their own.
 */
export async function tellAdmins(
  deps: Pick<PlatformJobDeps, "sql" | "mailer" | "config" | "log">,
  p: Found,
  action: AdminNotice,
  instruction: Instruction | null,
): Promise<number> {
  if (!p.tenantId || !instruction) return 0;
  const admins = await deps.sql<{ email: string; name: string; locale: Locale | null; zone: string }[]>`
    select email, name, locale, ${userZoneSql(deps.sql, "users.id")} as zone from users where tenant_id = ${p.tenantId} and 'global_admin' = any(roles) and erased_at is null and suspended_at is null
      and id is distinct from ${p.userId}::uuid and email not like '%.invalid'`;
  const [org] = await deps.sql<{ name: string }[]>`select name from tenants where id = ${p.tenantId}`;
  let sent = 0;
  for (const a of admins) {
    try {
      await deps.mailer.send(
        renderMail("support_action_admins", a.locale, a.email, {
          name: a.name || a.email,
          organisation: org?.name ?? "",
          topic: action,
          when: mailTimeIn(new Date(), a.locale, a.zone), // in the administrator's zone (ADR 0535 Z6)
          inviter: p.name || p.email,
          link: `${deps.config.webUrl}/admin/audit`,
          tenantId: p.tenantId,
          details:
            "ticket" in instruction
              ? supportTicketReference(a.locale, instruction.ticket)
              : supportExceptionReference(a.locale, instruction.verification),
        }),
      );
      sent++;
    } catch (err) {
      deps.log.warn({ err, action }, "support notice to administrators failed");
    }
  }
  return sent;
}

/** What the organisation's audit keeps of the instruction. */
export const instructionDetails = (i: Instruction | null) =>
  i
    ? "ticket" in i
      ? { instruction: { ticket: i.ticket } }
      : { instruction: { exception: i.exception, verification: i.verification } }
    : {};

/** The portal's own refusals (HttpError) as the job's error code. */
export async function refusedAs<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) throw new JobRefused(err.code, err.message);
    throw err;
  }
}

/** A community decision's refusal as the job's. */
export async function decided<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof PlatformDecisionRefused) throw new JobRefused(err.code, err.message);
    throw err;
  }
}

/** The memberships of an account, to end their sessions too. */
export const membershipsOf = (sql: Sql, accountId: string) =>
  sql<
    { id: string; tenantId: string }[]
  >`select id, tenant_id from users where account_id = ${accountId} and erased_at is null`;

// ── The kinds ───────────────────────────────────────────────────────────

export type Handler = (job: PlatformJob, deps: PlatformJobDeps, log: JobLog) => Promise<Outcome>;

/**
 * The job's logger without its info lines. Calls through, never a copy: a pino logger's methods need
 * their own `this` (a spread copy throws at the first warning).
 */
export const withoutInfo = (log: PlatformJobDeps["log"]) => ({
  info: () => {},
  warn: (obj: unknown, msg?: string) => log.warn(obj, msg),
  error: (obj: unknown, msg?: string) => log.error(obj, msg),
});

export interface JobLog {
  /** An entry in the organisation's audit trail, `operator.<action>`. */
  org(tenantId: string, action: string, target: string, details?: Record<string, unknown>): Promise<void>;
  /** An entry in the platform's audit trail, `platform.<action>`. */
  platform(action: string, target: string, details?: Record<string, unknown>): Promise<void>;
}

/** The person's own log entries: the membership's organisation, or the platform's for an account. */
export async function logPerson(log: JobLog, p: Found, action: string, instruction: Instruction | null = null) {
  if (p.tenantId && p.userId) await log.org(p.tenantId, action, `user:${p.userId}`, instructionDetails(instruction));
  else await log.platform(action, `account:${p.accountId}`);
}

export type SupportAction = "two_factor_reset" | "sign_in_unlocked" | "signed_out" | "membership_removed";

/**
 * Tells the person what the platform's support did to their account (ADR 0305). The platform's team
 * may be one person, so there is no second pair of eyes: the person is the check, and the email's
 * button opens a complaint ticket, which always reaches the platform's team. True when it went out.
 */
export async function tellPerson(
  deps: Pick<PlatformJobDeps, "sql" | "mailer" | "config" | "log">,
  p: Found,
  action: SupportAction,
  ticket?: number,
): Promise<boolean> {
  // An erased membership keeps only a pseudonymised address.
  if (p.erased || !p.email || p.email.endsWith(".invalid")) return false;
  const [org] = p.tenantId ? await deps.sql<{ name: string }[]>`select name from tenants where id = ${p.tenantId}` : [];
  // The moment in the person's zone, with its name (ADR 0535 addendum Z6).
  const when = mailTimeIn(new Date(), p.locale, await zoneOfMember(deps.sql, p.userId, p.accountId));
  try {
    await deps.mailer.send(
      renderMail("support_action", p.locale, p.email, {
        name: p.name || p.email,
        organisation: org?.name ?? siteNameOf(deps.config),
        topic: action,
        when,
        link: `${deps.config.webUrl}/help/tickets/new?category=complaint`,
        ...(ticket ? { details: supportTicketReference(p.locale, ticket) } : {}),
        ...(p.tenantId ? { tenantId: p.tenantId } : {}),
      }),
    );
    return true;
  } catch (err) {
    deps.log.warn({ err, action }, "support action notice failed");
    return false;
  }
}

export const noticeFailed = (what: string) =>
  new JobRefused("notice_failed", `the person could not be told by email, so ${what}; try again later`);

/**
 * A platform account (no organisation of its own): the platform is the controller of its own
 * processing, so the console decides on its restriction (ADR 0297). An organisation's accounts are
 * its own administrators' to decide, in the portal.
 */
export async function platformAccount(sql: Sql, accountId: string): Promise<string> {
  const [a] = await sql<
    { platform: boolean }[]
  >`select tenant_id is null as platform from accounts where id = ${accountId}`;
  if (!a) throw new JobRefused("not_found", "no such account");
  if (!a.platform)
    throw new JobRefused(
      "organisation_account",
      "this account belongs to an organisation: its administrators decide on its restriction",
    );
  return accountId;
}

export const ReasonText = z.string().trim().min(10).max(2000);
