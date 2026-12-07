import { can, type Role } from "@academy/contracts";
import type { Claims } from "../auth/plugin.js";
import type { Sql } from "../db/client.js";

import { operatorSettings } from "../operator/operator.js";

/**
 * Where the AI learning companion keeps a free learner's things when they use it without an
 * organisation (a platform account's own session, ADR 0340): their learner record in the personal
 * academy, the platform's own organisation (ADR 0127), the same record their ordered courses use
 * (ADR 0147, 0251). Made on first use. The companion's tables, keys and row-level rules stay those
 * of a membership (ADR 0138), so the vault is the person's alone as before, and the AI is the
 * platform's because the record is an external learner's (ADR 0095, 0109).
 *
 * Only for a platform account of its own (an organisation's own account has no session outside
 * it), and not in a single instance, which has no free learners (ADR 0269): null for anything
 * else, and for a record that was suspended or erased.
 */
export async function companionRecord(
  sql: Sql,
  academy: () => Promise<{ tenantId: string }>,
  accountId: string,
): Promise<{ id: string; tenantId: string; roles: Role[]; name: string; email: string } | null> {
  const [a] = await sql<{ email: string; name: string; locale: string | null }[]>`
    select email, name, locale from accounts where id = ${accountId} and tenant_id is null
  `;
  if (!a || !(await freeLearnersHere(sql))) return null;
  const { tenantId } = await academy();
  const find = async () =>
    (
      await sql<{ id: string; roles: Role[]; name: string; email: string; open: boolean }[]>`
      select id, roles, name, email, suspended_at is null and erased_at is null as open from users where tenant_id = ${tenantId} and account_id = ${accountId}
      order by created_at limit 1
    `
    )[0];
  let u = await find();
  if (!u) {
    // Never takes over a row of another account: an address already there without one stays as it is.
    await sql`
      insert into users (tenant_id, email, name, roles, locale, external, account_id) values (${tenantId}, ${a.email}, ${a.name}, '{student}', ${a.locale}, true, ${accountId})
      on conflict (tenant_id, email) do update set account_id = coalesce(users.account_id, excluded.account_id)
    `;
    u = await find();
  }
  if (!u?.open) return null;
  return { id: u.id, tenantId, roles: u.roles, name: u.name, email: u.email };
}

/**
 * Where a free learner's learner profile (level, interests, background) is kept (ADR 0352): with
 * their companion record, the platform's, in every session. `create`: make the record when there is
 * none yet (saving), else only find it (reading). The membership itself for everyone else.
 */
export async function profileHolder(
  sql: Sql,
  academy: () => Promise<{ tenantId: string }>,
  claims: Claims,
  create: boolean,
): Promise<{ tenantId: string; userId: string } | null> {
  const accountId = claims.kind === "account" ? claims.sub : await freeLearnerAccount(sql, claims);
  if (!accountId) return claims.kind === "account" || !claims.tid ? null : { tenantId: claims.tid, userId: claims.sub };
  if (create) {
    const record = await companionRecord(sql, academy, accountId);
    return record
      ? { tenantId: record.tenantId, userId: record.id }
      : claims.kind === "account"
        ? null
        : { tenantId: claims.tid, userId: claims.sub };
  }
  return findCompanionRecord(sql, accountId);
}

/** The account's companion record in the personal academy, if it has one (made by `companionRecord`); never makes it. */
export async function findCompanionRecord(
  sql: Sql,
  accountId: string,
): Promise<{ tenantId: string; userId: string } | null> {
  const [found] = await sql<{ id: string; tenantId: string }[]>`
    select u.id, u.tenant_id from users u join personal_academies p on p.tenant_id = u.tenant_id
    join accounts a on a.id = u.account_id and a.tenant_id is null
    where u.account_id = ${accountId} and u.suspended_at is null and u.erased_at is null order by u.created_at limit 1
  `;
  return found ? { tenantId: found.tenantId, userId: found.id } : null;
}

/**
 * The platform account whose companion memory a session reaches (ADR 0352): a platform account's own
 * session, or a free learner's session in an organisation. Null for everyone else.
 */
export async function companionAccountOf(sql: Sql, claims: Claims): Promise<string | null> {
  if (claims.kind !== "account") return freeLearnerAccount(sql, claims);
  const [a] = await sql<{ id: string }[]>`select id from accounts where id = ${claims.sub} and tenant_id is null`;
  return a?.id ?? null;
}

/** Whether this portal has free learners at all: not a single instance (ADR 0269). */
export const freeLearnersHere = async (sql: Sql) => (await operatorSettings(sql)).operationMode !== "single";

/**
 * The claims the companion's routes then act with: the learner record, as the account's session would
 * carry it. `accountId` is the platform account (a session's own `sub` in the account's own session,
 * its `acc` in an organisation's).
 */
export function asRecord(
  claims: Claims,
  record: { id: string; tenantId: string; roles: Role[]; name: string; email: string },
  accountId = claims.sub,
): Claims {
  return {
    sub: record.id,
    tid: record.tenantId,
    roles: record.roles,
    name: record.name,
    email: record.email,
    acc: accountId,
    ...(claims.cid ? { cid: claims.cid } : {}),
    ...(claims.via ? { via: claims.via } : {}),
    ...(claims.ro ? { ro: true } : {}),
    ...(claims.scp ? { scp: claims.scp } : {}),
    ...(claims.app ? { app: true as const } : {}),
  };
}

/** Trainers, mentors and administrators use AI as part of their work in the organisation, on its AI. */
const staffRoles = (roles: readonly Role[]) =>
  can({ roles: [...roles] }, "teach") ||
  can({ roles: [...roles] }, "mentor") ||
  can({ roles: [...roles] }, "manageOrg");

/**
 * The platform account behind a session in an organisation when the membership is a free
 * learner's (ADR 0352): a platform account (`accounts.tenant_id is null`) learning there as an
 * external learner, without a role of the organisation's staff. Null for the organisation's own
 * accounts and staff, whose companion stays the organisation's.
 */
export async function freeLearnerAccount(sql: Sql, claims: Claims): Promise<string | null> {
  if (claims.kind === "account" || !claims.tid) return null;
  const [u] = await sql<{ accountId: string; roles: Role[] }[]>`
    select u.account_id, u.roles from users u join accounts a on a.id = u.account_id
    where u.id = ${claims.sub} and u.tenant_id = ${claims.tid} and u.external and a.tenant_id is null and u.erased_at is null
  `;
  if (!u || staffRoles(u.roles)) return null;
  return u.accountId;
}

/**
 * Where a free learner's companion acts (ADR 0352): their one learner record in the personal
 * academy, in their own session and inside every organisation's course alike, so they have one
 * memory, the platform's. Null for every other session, which keeps acting as itself.
 */
export async function companionHome(
  sql: Sql,
  academy: () => Promise<{ tenantId: string }>,
  claims: Claims,
): Promise<Claims | null> {
  if (claims.kind === "account") {
    const record = await companionRecord(sql, academy, claims.sub);

    return record ? asRecord(claims, record) : null;
  }
  const accountId = await freeLearnerAccount(sql, claims);
  if (!accountId) return null;
  const record = await companionRecord(sql, academy, accountId);
  if (!record || record.id === claims.sub) return null;
  return asRecord(claims, record, accountId);
}

/**
 * The account's learner records in the personal academy with nothing to learn there (no course):
 * kept for the companion alone, so no organisation to enter. Signing in stays the account's own
 * session, and the organisation switcher doesn't list them; once a course is there, they count.
 */
export async function companionOnly(sql: Sql, accountId: string): Promise<Set<string>> {
  const rows = await sql<{ id: string }[]>`
    select u.id from users u join personal_academies p on p.tenant_id = u.tenant_id
    where u.account_id = ${accountId} and not exists (select 1 from course_enrollments e where e.user_id = u.id)
  `;
  return new Set(rows.map((r) => r.id));
}
