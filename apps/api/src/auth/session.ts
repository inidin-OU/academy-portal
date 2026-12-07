import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { AuthResponse, Locale, Role } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { Claims } from "./plugin.js";
import { HttpError } from "../errors.js";
import { hasDuty } from "@academy/contracts";
import { platformAudit } from "./platform.js";
import { accountMeasure } from "../notices/measures.js";
import { audit } from "../compliance/audit.js";

export interface UserRow {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  firstName: string;
  lastName: string;
  roles: Role[];
  locale: Locale | null;
  lastSignInAt: Date | null;
  /** Joined the organisation (signed up, registered, accepted, signed in); null for an open invitation. */
  joinedAt: Date | null;
  erasedAt: Date | null;
  createdAt: Date;
  external: boolean;
  /** The person behind this membership (see migrations/0064_accounts.sql); none for LMS-created people. */
  accountId: string | null;
  /** When they became an administrator here (migrations/0086_admin_two_factor.sql). */
  adminSince: Date | null;
  /** When they became the organisation's global administrator, who always needs a second step (migrations/0209_org_roles.sql). */
  globalAdminSince?: Date | null;
  /** Suspended by the organisation's directory (SCIM): the membership can't be entered meanwhile. */
  suspendedAt: Date | null;
  scimId: string | null;
  avatarKey: string | null;
  avatarPublic: boolean;
}

/** Photos are served by the API at /v1/<key> (see modules/profile/routes.ts). */
export const avatarUrl = (key: string | null) => (key ? `/v1/${key}` : null);

export const toUser = (u: UserRow): AuthResponse["user"] & { avatarUrl: string | null } => ({
  id: u.id,
  tenantId: u.tenantId,
  email: u.email,
  name: u.name,
  roles: u.roles,
  locale: u.locale ?? null,
  avatarUrl: avatarUrl(u.avatarKey),
});

/**
 * An account the platform's team suspended (ADR 0332) gets no session, whichever way it signs in;
 * its statement of reasons says until when and how to ask for a review.
 */
async function assertNotSuspended(sql: Sql, accountId: string | null): Promise<void> {
  if ((await accountMeasure(sql, accountId)) === "suspended")
    throw new HttpError(
      403,
      "account_suspended",
      "this account is suspended; the email with the reasons says how to ask for a review",
    );
  // An account being deleted is deactivated at once: no session until the link in
  // the confirmation email takes the deletion back.
  if (accountId) {
    const [leaving] = await sql`select 1 from accounts where id = ${accountId} and deletion_requested_at is not null`;
    if (leaving)
      throw new HttpError(
        403,
        "account_deletion_pending",
        "this account is being deleted; the link in the confirmation email takes the deletion back",
      );
  }
}

/** Portal rules a new session reports on (Admin console → Settings). */
export interface SessionPolicy {
  /** Until when an administrator may go on without a second step (auth/two-factor.ts); null when nothing is required. */
  twoFactorDeadline(accountId: string, adminSince: Date | null, globalAdminSince?: Date | null): Promise<Date | null>;
}

/** Administrators who must use two-step sign-in and haven't set it up yet: the web app sends them to set it up. */
async function twoFactorDue(
  policy: SessionPolicy | undefined,
  accountId: string | null,
  admin: boolean,
  adminSince: Date | null,
  globalAdminSince: Date | null = null,
) {
  const deadline =
    policy && accountId && admin ? await policy.twoFactorDeadline(accountId, adminSince, globalAdminSince) : null;
  return deadline ? { twoFactorRequired: true, twoFactorDeadline: deadline.toISOString() } : {};
}

/**
 * Signs a session token for a person in one of their organisations and records the sign-in.
 * `sso`: the person came through the organisation's company sign-in, which also stands in for
 * two-step sign-in (the company asks for it).
 */
export function sessionIssuer(app: FastifyInstance, sql: Sql, cellId: string, policy?: SessionPolicy) {
  return async (u: UserRow, opts: { sso?: boolean } = {}): Promise<AuthResponse> => {
    const claims: Claims = {
      sub: u.id,
      tid: u.tenantId,
      roles: u.roles,
      name: u.name,
      email: u.email,
      cid: cellId,
      ...(u.accountId ? { acc: u.accountId } : {}),
      ...(opts.sso ? { sso: u.tenantId } : {}),
      sid: randomUUID(),
    };
    // While a maintenance window is locked only its test accounts get a session (ADR 0284).
    await app.maintenance?.assertSignIn(u.accountId);
    await assertNotSuspended(sql, u.accountId);
    // Owner connection: sign-in happens before any tenant context exists. Every way in ends here, so
    // this is where a suspended or erased membership is turned away.
    // Every session given out is on the organisation's record, in the same transaction (GDPR
    // Art. 5(2)): who got which roles in it, when, and through company sign-in or not.
    const active = await sql.begin(async (tx) => {
      const [row] = await tx`
        update users set last_sign_in_at = now(), joined_at = coalesce(joined_at, now())
        where id = ${u.id} and suspended_at is null and erased_at is null returning id
      `;
      if (row) {
        await audit(tx, {
          tenantId: u.tenantId,
          actorId: u.id,
          action: "user.signed_in",
          target: `user:${u.id}`,
          details: { session: claims.sid, roles: u.roles, sso: !!opts.sso },
        });
      }
      return row;
    });
    if (!active)
      throw new HttpError(
        403,
        "membership_suspended",
        "this membership is suspended; ask the organisation's administrators",
      );
    // The next sign-in goes back to this organisation.
    if (u.accountId)
      await sql`update accounts set last_sign_in_at = now(), last_tenant_id = ${u.tenantId} where id = ${u.accountId}`;

    const due = opts.sso
      ? {}
      : await twoFactorDue(policy, u.accountId, hasDuty(u), u.adminSince, u.globalAdminSince ?? null);
    // A platform account at an organisation through its learner record (ADR 0023): the web app shows learning only.
    const [account] = u.accountId
      ? await sql<
          { platform: boolean; timeZone: string | null }[]
        >`select tenant_id is null as platform, time_zone from accounts where id = ${u.accountId}`
      : [];
    return {
      token: app.jwt.sign(claims),
      kind: u.external && account?.platform ? "learner" : "organisation",
      user: { ...toUser(u), timeZone: account?.timeZone ?? null },
      ...due,
    };
  };
}

/** The account side of a person, as a session needs it. */
export interface SessionAccount {
  id: string;
  email: string;
  name: string;
  locale: Locale | null;
}

/**
 * Signs a session without an organisation (a platform account, such as a free learner's):
 * `sub` and `acc` are the account, `tid` is empty, and only account routes accept it.
 */
export function accountSessionIssuer(app: FastifyInstance, sql: Sql, cellId: string) {
  return async (a: SessionAccount): Promise<AuthResponse> => {
    const claims: Claims = {
      sub: a.id,
      acc: a.id,
      tid: "",
      roles: [],
      name: a.name,
      email: a.email,
      cid: cellId,
      kind: "account",
      sid: randomUUID(),
    };
    await app.maintenance?.assertSignIn(a.id);
    await assertNotSuspended(sql, a.id);
    await sql`update accounts set last_sign_in_at = now() where id = ${a.id}`;
    // A session without an organisation is on the platform's record. The platform's team
    // are the console's people, never portal accounts (ADR 0450): no account here has an operator's duty.
    await platformAudit(sql, {
      actorId: a.id,
      action: "account.signed_in",
      target: `account:${a.id}`,
      details: { session: claims.sid },
    });
    const [zone] = await sql<{ timeZone: string | null }[]>`select time_zone from accounts where id = ${a.id}`;
    return {
      token: app.jwt.sign(claims),
      kind: "account",
      user: {
        id: a.id,
        tenantId: "",
        email: a.email,
        name: a.name,
        roles: [],
        locale: a.locale,
        avatarUrl: null,
        timeZone: zone?.timeZone ?? null,
      },
    };
  };
}

/** Loads a person by id across tenants (sign-in flows have no tenant context yet). */
export async function loadUser(sql: Sql, userId: string): Promise<UserRow | null> {
  const [u] = await sql<
    UserRow[]
  >`select * from users where id = ${userId} and erased_at is null and suspended_at is null`;
  return u ?? null;
}
