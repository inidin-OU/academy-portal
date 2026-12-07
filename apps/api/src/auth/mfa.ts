import { randomBytes } from "node:crypto";
import type { Redis } from "ioredis";
import type { AuthResponse, MfaChallenge, SecondFactor, SignInResult } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import { audit } from "../compliance/audit.js";
import type { PlatformKms } from "../crypto/kms.js";
import { HttpError } from "../errors.js";
import { clearLimit, limit } from "./ratelimit.js";
import { loadUser, type UserRow } from "./session.js";
import { loadAccount, type AccountRow } from "./accounts.js";
import { hashRecoveryCode, newRecoveryCodes, verifyTotp } from "./totp.js";

const TICKET_TTL = 300;
/** How long after a complete sign-in a passkey for the device can be added without a new code. */
const GRANT_TTL = 600;

export const wrongCode = () =>
  new HttpError(400, "wrong_code", "that code is not right; check the time on your phone, or use a recovery code");
const expired = () => new HttpError(400, "mfa_expired", "the sign-in took too long; start again");

interface Ticket {
  accountId: string;
  /** The membership (organisation) the sign-in enters once confirmed; null: the platform (no organisation). */
  userId: string | null;
  passwordOutdated?: boolean;
}

type Issue = (u: UserRow) => Promise<AuthResponse>;
type IssueAccount = (a: AccountRow) => Promise<AuthResponse>;

/**
 * Two-step sign-in, per account (the person, across organisations). After the first step
 * (password, email link, connected account) people who switched it on get a short-lived ticket
 * instead of a session, and trade it for one with a code from their authenticator app, a recovery
 * code, or a passkey. Passkey sign-ins skip the second step: a passkey is already something you
 * have and something you are (or know). Owner connection throughout: accounts have no tenant.
 */
export class TwoStep {
  constructor(
    private readonly deps: {
      sql: Sql;
      redis: Redis;
      kms: PlatformKms;
      issue: Issue;
      issueAccount: IssueAccount;
      passkeysOn: () => Promise<boolean>;
    },
  ) {}

  /** Seals the secret bound to its account, so it can't be copied onto another one. */
  seal(accountId: string, secret: string): Buffer {
    return this.deps.kms.sealSecret(`${accountId}:${secret}`);
  }

  /**
   * The account's secret. Secrets set up before accounts existed are bound to a membership of the
   * account; they are accepted and sealed to the account after their next correct code.
   */
  private async secretOf(a: AccountRow): Promise<{ secret: string; legacy: boolean } | null> {
    if (!a.totpSecret || !a.totpEnabledAt) return null;
    const [owner, secret] = this.deps.kms.openSecret(a.totpSecret).split(":");
    if (!owner || !secret) return null;
    if (owner === a.id) return { secret, legacy: false };
    const [member] = await this.deps.sql`select 1 from users where id = ${owner} and account_id = ${a.id}`;
    return member ? { secret, legacy: true } : null;
  }

  /**
   * A session in the membership's organisation (or, with none, on the platform), or a challenge when
   * the person uses two-step sign-in.
   */
  async signIn(
    account: AccountRow,
    membership: UserRow | null,
    opts: { passwordOutdated?: boolean } = {},
  ): Promise<SignInResult> {
    const challenge = await this.challenge(account, membership, opts);
    if (challenge) return challenge;
    return this.session(account, membership, opts);
  }

  private async session(a: AccountRow, u: UserRow | null, opts: { passwordOutdated?: boolean }): Promise<AuthResponse> {
    const session = u ? await this.deps.issue(u) : await this.deps.issueAccount(a);
    return opts.passwordOutdated ? { ...session, passwordOutdated: true } : session;
  }

  private async challenge(
    a: AccountRow,
    u: UserRow | null,
    opts: { passwordOutdated?: boolean },
  ): Promise<MfaChallenge | null> {
    const [keys] = await this.deps.sql<
      { n: number }[]
    >`select count(*)::int as n from passkeys where account_id = ${a.id}`;
    // A passkey counts as the second step for administrators (two-factor.ts), so it is asked for
    // here too, not only an authenticator app. Also while the platform has
    // passkeys switched off: the second step a person set up never falls
    // away by itself; until passkeys are back on, the person answers with a recovery code.
    const passkey = !!keys && keys.n > 0;
    if (!a.totpEnabledAt && !passkey) return null;
    const ticket = randomBytes(24).toString("base64url");
    await this.deps.redis.set(
      `mfa:ticket:${ticket}`,
      JSON.stringify({ accountId: a.id, userId: u?.id ?? null, ...opts } satisfies Ticket),
      "EX",
      TICKET_TTL,
    );
    const methods: SecondFactor[] = [
      ...(a.totpEnabledAt ? (["totp"] as const) : []),
      ...(passkey ? (["passkey"] as const) : []),
    ];
    return { mfaRequired: true, ticket, methods };
  }

  /** The account a second step's ticket is for; null when it expired. It only steers which passkeys are asked for. */
  async ticketAccount(ticket: string): Promise<string | null> {
    const raw = await this.deps.redis.get(`mfa:ticket:${ticket}`);
    return raw ? (JSON.parse(raw) as Ticket).accountId : null;
  }

  /** Trades a ticket and a code for a session. */
  async complete(ticket: string, code: string): Promise<AuthResponse> {
    const raw = await this.deps.redis.get(`mfa:ticket:${ticket}`);
    if (!raw) throw expired();
    const t = JSON.parse(raw) as Ticket;
    await limit(this.deps.redis, `mfa:${t.accountId}`, 10, 15 * 60);
    const account = await loadAccount(this.deps.sql, t.accountId);
    const user = t.userId ? await loadUser(this.deps.sql, t.userId) : null;
    if (!account || (t.userId && (!user || user.accountId !== account.id))) throw expired();
    if (!(await this.check(account, code))) throw wrongCode();
    // One use only: a second request with the same ticket finds nothing.
    if (!(await this.deps.redis.del(`mfa:ticket:${ticket}`))) throw expired();
    await clearLimit(this.deps.redis, `mfa:${t.accountId}`);
    if (user && !/^\d{6}$/.test(code.replace(/\s/g, ""))) {
      await withTenant(this.deps.sql, { tenantId: user.tenantId }, (tx) =>
        audit(tx, {
          tenantId: user.tenantId,
          actorId: user.id,
          action: "user.recovery_code_used",
          target: `user:${user.id}`,
        }),
      );
    }
    return { ...(await this.session(account, user, t)), ...(await this.passkeyGrant(account)) };
  }

  /**
   * After a sign-in that just passed the second step (or a passkey): a short-lived grant that adds a
   * passkey for this device without asking for a code again (ADR 0225). Only the sign-in's own
   * response carries it, so a session token alone can't add one. Without an authenticator app no
   * code is asked anyway.
   */
  async passkeyGrant(a: AccountRow): Promise<{ passkeyGrant?: string }> {
    if (!a.totpEnabledAt) return {};
    const grant = randomBytes(24).toString("base64url");
    await this.deps.redis.set(`passkey:grant:${grant}`, a.id, "EX", GRANT_TTL);
    return { passkeyGrant: grant };
  }

  /** `confirm`, or a grant from this account's sign-in a moment ago. */
  async confirmOrGrant(a: AccountRow, code: string | undefined, grant: string | undefined): Promise<void> {
    if (grant && (await this.deps.redis.get(`passkey:grant:${grant}`)) === a.id) return;
    await this.confirm(a, code);
  }

  /** A code from the authenticator app (each one works once) or an unused recovery code. */
  async check(a: AccountRow, code: string): Promise<boolean> {
    const digits = code.replace(/\s/g, "");
    if (/^\d{6}$/.test(digits)) {
      const found = await this.secretOf(a);
      const step = found ? verifyTotp(found.secret, digits) : null;
      if (step === null) return false;
      if ((await this.deps.redis.set(`totp:used:${a.id}:${step}`, "1", "EX", 120, "NX")) !== "OK") return false;
      if (found!.legacy)
        await this.deps.sql`update accounts set totp_secret = ${this.seal(a.id, found!.secret)} where id = ${a.id}`;
      return true;
    }
    const [used] = await this.deps.sql`
      update recovery_codes set used_at = now()
      where account_id = ${a.id} and code_hash = ${hashRecoveryCode(code)} and used_at is null
      returning id
    `;
    return Boolean(used);
  }

  /** Replaces the account's recovery codes; the new ones are returned once, only hashes are kept. */
  async newRecoveryCodes(accountId: string): Promise<string[]> {
    const codes = newRecoveryCodes();
    await this.deps.sql.begin(async (tx) => {
      await tx`delete from recovery_codes where account_id = ${accountId}`;
      await tx`insert into recovery_codes ${tx(codes.map((c) => ({ accountId, codeHash: hashRecoveryCode(c) })))}`;
    });
    return codes;
  }

  /** Requires a valid code from people who use two-step sign-in (no-op for everyone else). */
  async confirm(a: AccountRow, code: string | undefined): Promise<void> {
    if (!a.totpEnabledAt) return;
    await limit(this.deps.redis, `mfa:${a.id}`, 10, 15 * 60);
    if (!code || !(await this.check(a, code))) throw wrongCode();
  }
}
