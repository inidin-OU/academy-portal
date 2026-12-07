import type { Locale } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { UserRow } from "./session.js";
import { companionOnly } from "../companion/home.js";

/**
 * A person's sign-in (password, second factor): an organisation's own account with its one
 * membership, or a platform account with learner records in organisations (ADR 0023).
 */
export interface AccountRow {
  id: string;
  email: string;
  name: string;
  locale: Locale | null;
  /** The zone the person chose; null: automatic (ADR 0535). */
  timeZone: string | null;
  /** The zone the person's device last reported (ADR 0535). */
  detectedTimeZone: string | null;
  passwordHash: string | null;
  passwordChangedAt: Date | null;
  /** A start password from an administrator: signing in with it only leads to choosing an own one. */
  passwordChangeRequired: boolean;
  /** Sealed authenticator-app secret (see auth/mfa.ts); two-step sign-in is on once enabled. */
  totpSecret: Buffer | null;
  totpEnabledAt: Date | null;
  emailVerifiedAt: Date | null;
  lastSignInAt: Date | null;
  lastTenantId: string | null;
  /** The organisation this account belongs to alone; null for a platform account (ADR 0023). */
  tenantId: string | null;
  createdAt: Date;
}

export type Membership = UserRow & { tenantSlug: string; tenantName: string };

// Owner connection throughout: accounts span organisations and have no tenant.

export async function loadAccount(sql: Sql, id: string): Promise<AccountRow | null> {
  const [a] = await sql<AccountRow[]>`select * from accounts where id = ${id}`;
  return a ?? null;
}

/** The platform account with this email (organisations' own accounts are found through their organisation). */
export async function accountByEmail(sql: Sql, email: string): Promise<AccountRow | null> {
  const [a] = await sql<
    AccountRow[]
  >`select * from accounts where email = ${email.toLowerCase()} and tenant_id is null`;
  return a ?? null;
}

/**
 * Every account with this email: the platform account and each organisation's own (ADR 0023).
 * With `tenantId`, only those that enter that organisation: its own account, else a platform
 * account that learns there (a learner record).
 * With `platform`, only the platform account.
 */
export async function accountsByEmail(
  sql: Sql,
  email: string,
  scope: { tenantId?: string; platform?: boolean } = {},
): Promise<AccountRow[]> {
  const e = email.toLowerCase();
  if (scope.platform) return sql<AccountRow[]>`select * from accounts where email = ${e} and tenant_id is null`;
  if (scope.tenantId) {
    return sql<AccountRow[]>`
      select a.* from accounts a
      where a.email = ${e} and (a.tenant_id = ${scope.tenantId}
        or (a.tenant_id is null and exists (select 1 from users u where u.account_id = a.id and u.tenant_id = ${scope.tenantId} and u.erased_at is null)))
      order by a.tenant_id nulls last
    `;
  }
  return sql<AccountRow[]>`select * from accounts where email = ${e} order by tenant_id nulls first, created_at`;
}

/** The account behind a session: from the token, else (older tokens) from the membership. */
export async function accountIdOf(sql: Sql, user: { sub: string; acc?: string }): Promise<string | null> {
  if (user.acc) return user.acc;
  const [u] = await sql<{ accountId: string | null }[]>`select account_id from users where id = ${user.sub}`;
  return u?.accountId ?? null;
}

/** The organisations a person belongs to, by name. */
export async function memberships(sql: Sql, accountId: string): Promise<Membership[]> {
  return sql<Membership[]>`
    select u.*, t.slug as tenant_slug, t.name as tenant_name
    from users u join tenants t on t.id = u.tenant_id
    where u.account_id = ${accountId} and u.erased_at is null and u.suspended_at is null
    order by t.name
  `;
}

/**
 * The organisations a sign-in of this account may enter: all of them once the mailbox is proven;
 * before that only those the person joined themselves. Invitations someone sent to that email are
 * then entered only through the invitation link.
 */
export async function enterable(sql: Sql, account: AccountRow): Promise<Membership[]> {
  // The companion's own record of a free learner is no organisation to enter (ADR 0340).
  const kept = await companionOnly(sql, account.id);
  const all = (await memberships(sql, account.id)).filter((m) => !kept.has(m.id));
  return account.emailVerifiedAt ? all : all.filter((m) => m.joinedAt);
}

/**
 * Accounts an organisation manages: its own accounts (ADR 0023), with whatever company sign-in or
 * directory brought them. Their organisation's administrators delete them, not the person. A
 * platform account only learns, so it is always the person's own.
 */
export const companyManaged = (account: AccountRow): boolean => account.tenantId !== null;

/**
 * Organisations that let this address in only through their company sign-in ("Company sign-in
 * only" on an active connection with the address's domain proven), each with that connection.
 * Nothing while the platform has company sign-in switched off.
 */
export async function companyOnly(sql: Sql, email: string, enabled: boolean): Promise<Map<string, string>> {
  if (!enabled) return new Map();
  const rows = await sql<{ tenantId: string; connectionId: string }[]>`
    select distinct on (c.tenant_id) c.tenant_id, c.id as connection_id
    from sso_connections c join sso_domains d on d.connection_id = c.id
    where c.active and c.enforce and d.verified_at is not null and d.domain = ${email.slice(email.lastIndexOf("@") + 1).toLowerCase()}
    order by c.tenant_id, c.created_at
  `;
  return new Map(rows.map((r) => [r.tenantId, r.connectionId]));
}

/**
 * Whether a session may enter this membership: through the organisation's company sign-in
 * (`sso`) when it requires one, administrators included (ADR 0432): when the
 * company removes an administrator, their own password or passkey no longer lets them in. A broken
 * connection, or an organisation whose last administrator left, gets back in through the
 * platform's support (ADR 0433); switching company sign-in only on keeps an administrator's way in.
 */
export const mayEnter = (m: UserRow, locked: Map<string, string>, sso?: string) =>
  !locked.has(m.tenantId) || sso === m.tenantId;

/** A session for this membership needs the organisation's company sign-in (see `mayEnter`). */
export const companySignInRequired = () =>
  new HttpError(403, "company_sign_in", "this organisation signs you in with your company account");

/**
 * Which organisation a sign-in enters: the one asked for, else the one used last, else the most
 * recently used one, else the first by name; null when the person has none. Switching to another
 * needs no new sign-in.
 */
export function pickMembership(all: Membership[], account: AccountRow, tenantSlug?: string): Membership | null {
  if (tenantSlug) return all.find((m) => m.tenantSlug === tenantSlug) ?? null;
  const last = all.find((m) => m.tenantId === account.lastTenantId);
  if (last) return last;
  const used = all.filter((m) => m.lastSignInAt).sort((a, b) => b.lastSignInAt!.getTime() - a.lastSignInAt!.getTime());
  return used[0] ?? all[0] ?? null;
}

/**
 * The person proved they read this mailbox while choosing a new password (an invitation, a reset).
 * The first time, every way in that was set up before is dropped: whoever set it up may not be the
 * person who reads the mail, and from now on the account reaches all its organisations, including
 * invitations nobody accepted yet. Returns true when that happened, so the caller can end the
 * sessions that used them.
 */
export async function proveMailbox(sql: Sql, account: AccountRow): Promise<boolean> {
  if (account.emailVerifiedAt) return false;
  await sql.begin(async (tx) => {
    await tx`
      update accounts set email_verified_at = now(), password_hash = null, password_changed_at = null, password_change_required = false, totp_secret = null, totp_enabled_at = null
      where id = ${account.id}
    `;
    await tx`delete from recovery_codes where account_id = ${account.id}`;
    await tx`delete from passkeys where account_id = ${account.id}`;
    await tx`delete from user_identities where account_id = ${account.id}`;
    await revokeEveryToken(tx, account.id);
  });
  return true;
}

/**
 * Revokes every access token and connected agent of an account and of all its memberships. A new
 * password ends what the old one let anyone set up, not only the sessions.
 * Owner connection: memberships of several organisations at once.
 */
export async function revokeEveryToken(sql: Sql | Tx, accountId: string): Promise<void> {
  await sql`update account_access_tokens set revoked_at = now() where account_id = ${accountId} and revoked_at is null`;
  await sql`update access_tokens set revoked_at = now() where revoked_at is null and user_id in (select id from users where account_id = ${accountId})`;
  await sql`update oauth_refresh_tokens set revoked_at = now() where revoked_at is null and user_id in (select id from users where account_id = ${accountId})`;
  await sql`update oauth_refresh_tokens set revoked_at = now() where revoked_at is null and account_id = ${accountId}`;
  // The learning app's paired devices end with them (ADR 0363): a new password pairs them anew.
  await sql`update app_devices set revoked_at = now() where revoked_at is null and account_id = ${accountId}`;
  await sql`update app_devices set revoked_at = now() where revoked_at is null and user_id in (select id from users where account_id = ${accountId})`;
  // A calendar feed's secret address is a way in too: a new password, or signing out
  // everywhere, ends it; the person makes a new one.
  await sql`delete from calendar_feeds where user_id in (select id from users where account_id = ${accountId})`;
}
