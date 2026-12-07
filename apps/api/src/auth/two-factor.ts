/** Checks the grace period and enforcement of two-step sign-in for administrators. */
import type { Sql } from "../db/client.js";
import { loadSettings } from "./platform-settings.js";

/** How long administrators have to set up a second step once the platform requires it. */
export const GRACE_DAYS = 14;
const CACHE_MS = 60_000;

/** When the platform started requiring two-step sign-in of administrators (null while it doesn't). */
async function requiredSince(sql: Sql, allowSignup: boolean): Promise<Date | null> {
  if (!(await loadSettings(sql, allowSignup)).twoFactorForAdmins) return null;
  const [row] = await sql<{ value: unknown; updatedAt: Date }[]>`
    select coalesce((select value from platform_settings where key = 'twoFactorForAdminsSince'), 'null'::jsonb) as value,
      (select updated_at from platform_settings where key = 'twoFactorForAdmins') as updated_at
  `;
  return typeof row?.value === "string" ? new Date(row.value) : (row?.updatedAt ?? new Date());
}

/**
 * An authenticator app or a passkey: either is the second step. The password sign-in asks for a passkey
 * also while passkeys are switched off (answered then with a recovery code, mfa.ts), so it
 * counts whatever the switch says.
 */
export async function hasSecondStep(sql: Sql, accountId: string, passkeys = true): Promise<boolean> {
  const [row] = await sql`
    select 1 where exists (select 1 from accounts where id = ${accountId} and totp_enabled_at is not null)
      or (${passkeys} and exists (select 1 from passkeys where account_id = ${accountId}))
  `;
  return !!row;
}

/**
 * Until when an administrator may go on without a second step: 14 days after the later of the
 * platform requiring it and the person becoming an administrator. A global administrator of an
 * organisation always needs one: 14 days after becoming one (ADR 0135), whatever the platform says.
 * null when nothing is required (the rule is off and the person isn't a global administrator, the
 * person has a second step, or the account is an LMS-created person's).
 */
export async function twoFactorDeadline(
  sql: Sql,
  allowSignup: boolean,
  accountId: string | null,
  adminSince: Date | null,
  globalAdminSince: Date | null = null,
): Promise<Date | null> {
  if (!accountId) return null;
  const since = await requiredSince(sql, allowSignup);
  if (!since && !globalAdminSince) return null;
  if (await hasSecondStep(sql, accountId)) return null;
  const start = since && adminSince && adminSince > since ? adminSince : since;
  const deadlines = [start, globalAdminSince]
    .filter((d): d is Date => !!d)
    .map((d) => d.getTime() + GRACE_DAYS * 86400_000);
  return new Date(Math.min(...deadlines));
}

const cache = new Map<string, { at: number; paused: boolean }>();

/** Forgets cached answers, so a second step set up just now counts at once. */
export function forgetTwoFactor(): void {
  cache.clear();
}

async function cached(key: string, compute: () => Promise<boolean>): Promise<boolean> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.paused;
  const paused = await compute();
  if (cache.size > 10_000) cache.clear();
  cache.set(key, { at: Date.now(), paused });
  return paused;
}

/**
 * Whether a membership's administrator rights are paused: the grace period ran out without a
 * second step. A session from the organisation's company sign-in counts as two-step (the company
 * asks for it).
 */
export function orgAdminPaused(
  sql: Sql,
  allowSignup: boolean,
  claims: { sub: string; tid: string; sso?: string },
): Promise<boolean> {
  if (claims.sso && claims.sso === claims.tid) return Promise.resolve(false);
  return cached(`user:${claims.sub}`, async () => {
    const [u] = await sql<
      { accountId: string | null; adminSince: Date | null; globalAdminSince: Date | null }[]
    >`select account_id, admin_since, global_admin_since from users where id = ${claims.sub}`;
    const deadline = u
      ? await twoFactorDeadline(sql, allowSignup, u.accountId, u.adminSince, u.globalAdminSince)
      : null;
    return !!deadline && deadline.getTime() < Date.now();
  });
}
