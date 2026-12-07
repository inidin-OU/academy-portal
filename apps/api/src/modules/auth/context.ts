/** What the sign-in routes share: the services, the session issuers, the sign-in rules and helpers, built once in parts. */
import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Redis } from "ioredis";
import {
  EmailRequest,
  isMfaChallenge,
  OAuthProvider,
  type AccountChoice,
  type AccountInfo,
  type LearnerProfile,
  type ConnectedAccount,
  type SignInResult,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import type { Config } from "../../config.js";
import { audit } from "../../compliance/audit.js";
import { identityManagement } from "../../hr/identity.js";
import { misdirected, type CellDirectory, type CellInfo } from "../../cells/directory.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import type { Mailer } from "../../mail/mailer.js";
import { tokenCell, type TokenPurpose } from "../../auth/tokens.js";
import { limit } from "../../auth/ratelimit.js";
import { sendAccountLink, sendLink } from "../../auth/invitations.js";
import { accountSessionIssuer, loadUser, sessionIssuer, toUser, type UserRow } from "../../auth/session.js";
import { profileHolder } from "../../companion/home.js";
import { personalAcademy } from "../../commons/academy.js";
import { loadSettings, platformAudit, platformPolicy } from "../../auth/platform.js";
import {
  accountsByEmail,
  companyManaged,
  companyOnly,
  companySignInRequired,
  enterable,
  loadAccount,
  mayEnter,
  memberships,
  proveMailbox,
  pickMembership,
  type AccountRow,
} from "../../auth/accounts.js";
import { OAuthClients, pkcePair, type OAuthProfile } from "../../auth/oauth.js";
import { signInMethods } from "../../auth/methods.js";
import { revokeAccount } from "../../auth/plugin.js";
import { publicProfileOf } from "../profile/repo.js";
import type { TwoStep } from "../../auth/mfa.js";
import type { Passkeys, PasskeyRow } from "../../auth/passkeys.js";
import { toPasskeyInfo } from "./security.js";
import { emailChangeInfo } from "./email.js";
import { zonesOf } from "../../time/person-zone.js";

export interface Deps {
  sql: Sql;
  redis: Redis;
  config: Config;
  directory: CellDirectory;
  identities: IdentityDirectory;
  mailer: Mailer;
  twoStep: TwoStep;
  passkeys: Passkeys;
}

export interface OAuthState {
  provider: OAuthProvider;
  verifier: string;
  intent: "login" | "invite" | "link";
  inviteToken?: string;
  /** link: the account to connect, and the membership it was done from (for the audit trail). */
  accountId?: string;
  userId?: string;
  tenantId?: string;
}

export const STATE_TTL = 600;
export const invalidCredentials = () => new HttpError(401, "invalid_credentials", "the email or password is not right");
export const badLink = () =>
  new HttpError(400, "invalid_link", "this link has expired or was already used; ask for a new one");
export const now = () => Math.floor(Date.now() / 1000);

/** Where a finished sign-in goes from a redirect: a session token, or the second step. */
export const signInFragment = (r: SignInResult): Record<string, string> =>
  isMfaChallenge(r) ? { mfa: r.ticket, methods: r.methods.join(",") } : { token: r.token };

/** The services and the route registrar. */
function authBase(app: FastifyInstance, deps: Deps) {
  return { app, ...deps };
}
type AuthBase = ReturnType<typeof authBase>;

/** The sign-in helpers, part 1 of 5. */
function authPart1(c: AuthBase) {
  const { app, sql, config, directory, identities, mailer, twoStep } = c;
  const issue = sessionIssuer(app, sql, directory.self.id, platformPolicy(sql, config.allowSignup));
  const oauth = new OAuthClients(config.oauth);
  const mail = { sql, mailer, config };
  const devLogin = config.authMode === "dev" && config.env !== "production";
  const issueAccount = accountSessionIssuer(app, sql, directory.self.id);
  const settings = () => loadSettings(sql, config.allowSignup);
  const methods = async () => signInMethods(await settings(), oauth, devLogin, config.docs.siteUrl);
  const methodOff = () => new HttpError(403, "method_disabled", "this way of signing in is switched off");
  const ssoStartUrl = (connectionId: string, email: string) =>
    `${config.cell.apiUrl}/v1/auth/sso/${connectionId}/start?${new URLSearchParams({ login_hint: email })}`;

  /** Another cell that knows this email, when this cell has no account for it (data residency). */
  async function remoteCell(email: string): Promise<CellInfo | undefined> {
    const entry = (await identities.find(email)).find((e) => !directory.isLocal(e.cellId));
    return entry ? directory.cell(entry.cellId) : undefined;
  }

  /** Organisations this account enters only through their company sign-in (see `companyOnly`). */
  const lockedFor = async (account: AccountRow) => companyOnly(sql, account.email, (await settings()).orgSignIn);

  /** The organisation a sign-in of this account enters (see `pickMembership`, `enterable` and `mayEnter`). */
  async function entry(account: AccountRow, tenantSlug?: string): Promise<UserRow | null> {
    const locked = await lockedFor(account);
    return pickMembership(
      (await enterable(sql, account)).filter((m) => mayEnter(m, locked)),
      account,
      tenantSlug,
    );
  }

  /** The organisation behind a sign-in page's `?org=` in this cell; undefined when there is none. */
  async function tenantIdOf(slug: string | undefined): Promise<string | undefined> {
    if (!slug) return undefined;
    const [t] = await sql<{ id: string }[]>`select id from tenants where slug = ${slug}`;
    return t?.id;
  }

  /**
   * An organisation's own account that can't enter its organisation (ADR 0023: it has no session
   * outside it): through the company sign-in only, or not at all (suspended).
   */
  async function noEntry(account: AccountRow): Promise<HttpError> {
    const [own] = await memberships(sql, account.id);
    return own && !mayEnter(own, await lockedFor(account))
      ? companySignInRequired()
      : new HttpError(403, "no_access", "this account can't enter its organisation right now");
  }

  /** A sign-in for one particular membership (from its link): refused where only the company sign-in lets people in. */
  async function guard(account: AccountRow, user: UserRow): Promise<void> {
    if (!mayEnter(user, await lockedFor(account))) throw companySignInRequired();
  }

  /**
   * Signs the account in: to the organisation asked for or used last, else to the account itself
   * (no organisation: students who haven't joined one yet, platform administrators). null when an
   * organisation was asked for that the account can't enter. An organisation's own account only
   * ever enters its organisation.
   */
  async function signInTo(
    account: AccountRow,
    opts: { tenantSlug?: string; passwordOutdated?: boolean } = {},
  ): Promise<SignInResult | null> {
    const target = await entry(account, opts.tenantSlug);
    if (target) return twoStep.signIn(account, target, opts);
    if (account.tenantId) throw await noEntry(account);
    if (opts.tenantSlug) return null;
    return twoStep.signIn(account, null, opts);
  }
  return {
    ...c,
    issue,
    oauth,
    mail,
    devLogin,
    issueAccount,
    settings,
    methods,
    methodOff,
    ssoStartUrl,
    remoteCell,
    lockedFor,
    entry,
    tenantIdOf,
    noEntry,
    guard,
    signInTo,
  };
}
type AuthPart1 = ReturnType<typeof authPart1>;

/** The sign-in helpers, part 2 of 5. */
function authPart2(c: AuthPart1) {
  const { sql, redis, config, directory, identities, mail, settings, methodOff, remoteCell, entry, tenantIdOf } = c;

  /** The accounts one email and password opened, for the person to pick from. */
  async function choices(accounts: AccountRow[]): Promise<AccountChoice[]> {
    return Promise.all(
      accounts.map(async (a): Promise<AccountChoice> => {
        if (!a.tenantId) return { organisation: null };
        const [t] = await sql<
          { slug: string; name: string }[]
        >`select slug, name from tenants where id = ${a.tenantId}`;
        return { organisation: t ? { slug: t.slug, name: t.name } : null };
      }),
    );
  }

  /** Links from another cell are routed there (the token starts with its cell id). */
  function routeToken(token: string, reply: FastifyReply): boolean {
    const cellId = tokenCell(token);
    if (directory.isLocal(cellId)) return false;
    const cell = directory.cell(cellId);
    if (!cell) throw badLink();
    void reply.status(421).send(misdirected(cell));
    return true;
  }

  /**
   * Someone takes over an account by proving its mailbox while setting a new password (accepting
   * an invitation, resetting). The first time, earlier credentials are gone, and so are the
   * sessions that used them (see `proveMailbox`).
   */
  async function proven(account: AccountRow): Promise<AccountRow> {
    if (await proveMailbox(sql, account)) await revokeAccount(redis, account.id, now());
    return (await loadAccount(sql, account.id))!;
  }

  /**
   * A sign-in link or a provider-verified email proves a platform account's mailbox too. A platform
   * account whose mailbox nobody proved got its password from a public course or event
   * registration, which anyone can send with someone else's address: that password goes, so whoever
   * chose it has no way in once the person reading the mail signs in.
   * Organisations' own accounts keep theirs: their administrators and signup set them up.
   */
  const provenPlatform = (account: AccountRow) => (account.tenantId ? Promise.resolve(account) : proven(account));

  /** The account behind a membership found through a link; LMS-created people have none. */
  async function accountOf(user: UserRow | null): Promise<AccountRow | null> {
    return user?.accountId ? loadAccount(sql, user.accountId) : null;
  }

  // ── One-time email links: sign-in and password reset ────────────────────

  const sendLinks =
    (purpose: Extract<TokenPurpose, "magic" | "reset">) =>
    async (req: { body: unknown; ip: string }, reply: FastifyReply) => {
      const body = parseBody(EmailRequest, req.body);
      if (purpose === "magic" && !(await settings()).magicLink) throw methodOff();
      await limit(redis, `${purpose}:${identities.hash(body.email)}`, 5, 15 * 60);
      await limit(redis, `${purpose}-ip:${req.ip}`, 30, 15 * 60);
      // On an organisation's page only its account; elsewhere one email per account with this address.
      const tenantId = await tenantIdOf(body.tenantSlug);
      const accounts = body.tenantSlug && !tenantId ? [] : await accountsByEmail(sql, body.email, { tenantId });
      if (!accounts.length) {
        const remote = await remoteCell(body.email);
        if (remote) return reply.status(421).send(misdirected(remote));
      }
      for (const account of tenantId ? accounts.slice(0, 1) : accounts) {
        // For the organisation the sign-in enters; a platform account without one gets a link for itself.
        const target = await entry(account, body.tenantSlug);
        if (target)
          await sendLink(mail, purpose, { tenantId: target.tenantId, userId: target.id, locale: body.locale });
        else if (!account.tenantId && !body.tenantSlug) await sendAccountLink(mail, purpose, account, body.locale);
      }
      // Same answer whether or not the address has an account.
      return reply.status(202).send({ ok: true });
    };

  // ── Google, Microsoft, GitHub ───────────────────────────────────────────

  const redirectUri = (p: OAuthProvider) => `${config.cell.apiUrl}/v1/auth/oauth/${p}/callback`;
  const toWeb = (path: string, params: Record<string, string>) =>
    `${config.webUrl}${path}#${new URLSearchParams(params).toString()}`;
  return { ...c, choices, routeToken, proven, provenPlatform, accountOf, sendLinks, redirectUri, toWeb };
}
type AuthPart2 = ReturnType<typeof authPart2>;

/** The sign-in helpers, part 3 of 5. */
function authPart3(c: AuthPart2) {
  const { app, sql, redis, config, oauth, methods, redirectUri } = c;
  const providerParam = async (req: { params: unknown }) => {
    const parsed = OAuthProvider.safeParse((req.params as { provider: string }).provider);
    if (!parsed.success || !(await methods()).oauth.includes(parsed.data))
      throw new HttpError(404, "provider_unavailable", "this sign-in option is not available");
    return parsed.data;
  };
  async function beginOAuth(
    provider: OAuthProvider,
    state: Omit<OAuthState, "provider" | "verifier">,
    loginHint?: string,
  ) {
    const { verifier, challenge } = pkcePair();
    const id = randomBytes(24).toString("base64url");
    await redis.set(
      `oauth:state:${id}`,
      JSON.stringify({ ...state, provider, verifier } satisfies OAuthState),
      "EX",
      STATE_TTL,
    );
    return oauth.authorizeUrl(provider, { state: id, challenge, redirectUri: redirectUri(provider), loginHint });
  }

  /**
   * Connects a provider identity to an account; recorded in the organisation it was done from, or
   * in the platform's log for a session without one.
   */
  async function linkIdentity(
    accountId: string,
    actor: { id: string; tenantId: string } | null,
    provider: OAuthProvider,
    profile: OAuthProfile,
  ) {
    await sql`
      insert into user_identities (account_id, provider, subject, email)
      values (${accountId}, ${provider}, ${profile.subject}, ${profile.email})
      on conflict (account_id, provider) where provider <> 'sso' do update set subject = excluded.subject, email = excluded.email
    `;
    if (actor) {
      await withTenant(sql, { tenantId: actor.tenantId }, (tx) =>
        audit(tx, {
          tenantId: actor.tenantId,
          actorId: actor.id,
          action: "user.account_connected",
          target: `user:${actor.id}`,
          details: { provider },
        }),
      );
    } else {
      await platformAudit(sql, {
        actorId: accountId,
        action: "user.account_connected",
        target: `account:${accountId}`,
        details: { provider },
      });
    }
  }

  // ── Organisations of the signed-in person ───────────────────────────────

  // The person's own account: in an organisation, or (platform administrators) without one.
  const mine = { preHandler: [app.authenticateAccount] };

  // ── The signed-in person's own account ──────────────────────────────────

  /** Whether the person may delete their own account (see DELETE /v1/me/account). */
  async function deletion(a: AccountRow | null): Promise<AccountInfo["deletion"]> {
    if (!a) return { allowed: false, reason: "no_account" };
    return companyManaged(a) ? { allowed: false, reason: "company_account" } : { allowed: true };
  }

  /** The account page for a session without an organisation: sign-in settings, nothing else. */
  const academy = () => personalAcademy(sql, config.cell);
  return { ...c, providerParam, beginOAuth, linkIdentity, mine, deletion, academy };
}
type AuthPart3 = ReturnType<typeof authPart3>;

/** The sign-in helpers, part 4 of 5. */
function authPart4(c: AuthPart3) {
  const { sql, settings, deletion, academy } = c;
  /** The learner profile where it is kept (`profileHolder`), if any. */
  async function learnerProfileOf(
    holder: { tenantId: string; userId: string } | null,
  ): Promise<Omit<LearnerProfile, "firstName" | "lastName"> | undefined> {
    if (!holder) return undefined;
    const [p] = await withTenant(
      sql,
      { tenantId: holder.tenantId },
      (tx) => tx<Omit<LearnerProfile, "firstName" | "lastName">[]>`
      select level, interests, background from learner_profiles where user_id = ${holder.userId}`,
    );
    return p;
  }
  const profileFields = async (holder: { tenantId: string; userId: string } | null) => {
    const p = await learnerProfileOf(holder);
    return { level: p?.level ?? null, interests: p?.interests ?? "", background: p?.background ?? "" };
  };

  async function accountOnly(accountId: string): Promise<AccountInfo> {
    const a = await loadAccount(sql, accountId);
    if (!a) throw new HttpError(401, "unauthenticated", "account no longer exists");
    const ids = await sql<{ provider: OAuthProvider; email: string | null; createdAt: Date }[]>`
      select provider, email, created_at from user_identities where account_id = ${a.id} and provider <> 'sso' order by provider
    `;
    const [codes] = await sql<
      { n: number }[]
    >`select count(*)::int as n from recovery_codes where account_id = ${a.id} and used_at is null`;
    const keys = await sql<PasskeyRow[]>`select * from passkeys where account_id = ${a.id} order by created_at`;
    const [firstName, ...rest] = a.name.split(" ");
    const [membership] = a.tenantId
      ? await sql<
          { id: string; firstName: string; lastName: string }[]
        >`select id,first_name,last_name from users where account_id=${a.id} and tenant_id=${a.tenantId} and erased_at is null`
      : [];
    const management =
      membership && a.tenantId
        ? await withTenant(sql, { tenantId: a.tenantId }, (tx) => identityManagement(tx, membership.id))
        : { managedFields: [], fieldSources: {} };
    return {
      identityManagement: management,
      user: { id: a.id, tenantId: "", email: a.email, name: a.name, roles: [], locale: a.locale, avatarUrl: null },
      organisation: null,
      hasPassword: !!a.passwordHash,
      twoFactor: { totp: !!a.totpEnabledAt, recoveryCodesLeft: codes?.n ?? 0 },
      passkeys: keys.map(toPasskeyInfo),
      connected: ids.map((i) => ({ provider: i.provider, email: i.email, createdAt: i.createdAt.toISOString() })),
      profile: {
        firstName: membership?.firstName ?? firstName ?? "",
        lastName: membership?.lastName ?? rest.join(" "),
        ...(await profileFields(
          a.tenantId
            ? null
            : await profileHolder(
                sql,
                academy,
                { sub: a.id, tid: "", roles: [], name: "", email: "", kind: "account" },
                false,
              ),
        )),
      },
      publicProfile: { avatarUrl: null, avatarPublic: false, canList: false, listed: false, headline: "", bio: "" },
      deletion: await deletion(a),
      emailChange: await emailChangeInfo(sql, a, (await settings()).orgSignIn),
      timeZone: await zonesOf(sql, a, a.tenantId),
    };
  }
  return { ...c, learnerProfileOf, profileFields, accountOnly };
}
type AuthPart4 = ReturnType<typeof authPart4>;

/** The sign-in helpers, part 5 of 5. */
function authPart5(c: AuthPart4) {
  const { sql, settings, deletion, academy, learnerProfileOf } = c;

  async function account(userId: string, tenantId: string): Promise<AccountInfo> {
    const accountId = (await loadUser(sql, userId))?.accountId ?? null;
    const a = accountId ? await loadAccount(sql, accountId) : null;
    const ids = accountId
      ? await sql<{ provider: OAuthProvider; email: string | null; createdAt: Date }[]>`
          select provider, email, created_at from user_identities where account_id = ${accountId} and provider <> 'sso' order by provider
        `
      : [];
    const [codes] = accountId
      ? await sql<
          { n: number }[]
        >`select count(*)::int as n from recovery_codes where account_id = ${accountId} and used_at is null`
      : [];
    const keys = accountId
      ? await sql<PasskeyRow[]>`select * from passkeys where account_id = ${accountId} order by created_at`
      : [];
    const canDelete = await deletion(a);
    const emailChange = await emailChangeInfo(sql, a, (await settings()).orgSignIn);
    // A free learner's profile is the platform's, with their companion (ADR 0352): the same in every session.
    const holder = await profileHolder(
      sql,
      academy,
      { sub: userId, tid: tenantId, roles: [], name: "", email: "" },
      false,
    );
    return withTenant(sql, { tenantId }, async (tx) => {
      const [u] = await tx<UserRow[]>`select * from users where id = ${userId}`;
      if (!u) throw new HttpError(401, "unauthenticated", "user no longer exists");
      const [t] = await tx<{ slug: string; name: string }[]>`select slug, name from tenants where id = ${tenantId}`;
      const connected: ConnectedAccount[] = ids.map((i) => ({
        provider: i.provider,
        email: i.email,
        createdAt: i.createdAt.toISOString(),
      }));
      const p = await learnerProfileOf(holder);
      const profile: LearnerProfile = {
        firstName: u.firstName,
        lastName: u.lastName,
        level: p?.level ?? null,
        interests: p?.interests ?? "",
        background: p?.background ?? "",
      };
      return {
        user: toUser(u),
        identityManagement: await identityManagement(tx, userId),
        organisation: t!,
        hasPassword: !!a?.passwordHash,
        twoFactor: { totp: !!a?.totpEnabledAt, recoveryCodesLeft: codes?.n ?? 0 },
        passkeys: keys.map(toPasskeyInfo),
        connected,
        profile,
        publicProfile: await publicProfileOf(tx, userId),
        deletion: canDelete,
        emailChange,
        timeZone: await zonesOf(tx, a, tenantId),
      };
    });
  }
  return { ...c, account };
}

/** Everything the sign-in routes use. */
export function openAuth(app: FastifyInstance, deps: Deps) {
  return authPart5(authPart4(authPart3(authPart2(authPart1(authBase(app, deps))))));
}

export type AuthContext = ReturnType<typeof openAuth>;
