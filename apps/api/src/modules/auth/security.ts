/** My account → Security: two-step sign-in, recovery codes and passkeys of the signed-in person. */
import type { FastifyInstance, RouteShorthandOptions } from "fastify";
import type { Redis } from "ioredis";
import {
  AddPasskeyRequest,
  PasskeyRegistrationOptionsRequest,
  RenamePasskeyRequest,
  SecondFactorCodeRequest,
  type PasskeyInfo,
  type PasskeyOptions,
  type RecoveryCodes,
  type TotpSetup,
  hasDuty,
  type TwoFactorRequirement,
} from "@academy/contracts";
import { isUniqueViolation, type Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { recordForSession } from "../../auth/platform.js";
import type { Claims } from "../../auth/plugin.js";
import { limit } from "../../auth/ratelimit.js";
import { accountIdOf, loadAccount, type AccountRow } from "../../auth/accounts.js";
import { wrongCode, type TwoStep } from "../../auth/mfa.js";
import type { Passkeys, PasskeyRow } from "../../auth/passkeys.js";
import { newTotpSecret, totpUri, verifyTotp } from "../../auth/totp.js";
import { forgetTwoFactor, twoFactorDeadline } from "../../auth/two-factor.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";

interface Deps {
  sql: Sql;
  redis: Redis;
  twoStep: TwoStep;
  passkeys: Passkeys;
  mailer: Mailer;
  /** The web app's address, for the link in the new-passkey email. */
  webUrl: string;
  /** Shown in authenticator apps next to the account. */
  issuer: string;
  /** ALLOW_SIGNUP: the platform settings fall back on it (two-step rule for administrators). */
  allowSignup: boolean;
}

const SETUP_TTL = 600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const passkeyId = (req: { params: unknown }) => {
  const { id } = req.params as { id: string };
  if (!UUID.test(id)) throw new HttpError(404, "not_found", "passkey not found");
  return id;
};

/** A passkey as the API shows it: name and dates, never the key itself. */
export const toPasskeyInfo = (p: Pick<PasskeyRow, "id" | "name" | "createdAt" | "lastUsedAt">): PasskeyInfo => ({
  id: p.id,
  name: p.name,
  createdAt: p.createdAt.toISOString(),
  lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
});

/**
 * The signed-in person's own sign-in security (My account → Security): two-step sign-in with an
 * authenticator app, recovery codes, and passkeys. They belong to the account, so they apply in
 * every organisation the person is in; changes are recorded in the organisation they made them
 * from. Changes that would weaken or bypass two-step sign-in (switching it off, adding a passkey)
 * need a current code, so a stolen session alone can't do them.
 */
export async function securityRoutes(app: FastifyInstance, deps: Deps) {
  const { sql } = deps;
  // Sessions in an organisation or without one (a platform account).
  const authed = { preHandler: [app.authenticateAccount] };
  const me = async (user: Claims): Promise<AccountRow> => {
    const id = await accountIdOf(sql, user);
    const a = id && (await loadAccount(sql, id));
    // People created by an LMS sign in there and have no account of their own here.
    if (!a) throw new HttpError(409, "no_account", "sign-in settings are managed by your learning platform");
    return a;
  };
  const record = (user: Claims, action: string, details?: Record<string, unknown>) =>
    recordForSession(sql, user, action, details);
  const ctx: Ctx = { ...deps, authed, me, record };
  registerTwoFactor(app, ctx);
  registerPasskeys(app, ctx);
}

/** What the security routes share: the dependencies plus the session guard and helpers, built once. */
interface Ctx extends Deps {
  authed: RouteShorthandOptions;
  me: (user: Claims) => Promise<AccountRow>;
  record: (user: Claims, action: string, details?: Record<string, unknown>) => Promise<unknown>;
}

/** The two-step requirement and the authenticator app (TOTP) with its recovery codes. */
function registerTwoFactor(app: FastifyInstance, ctx: Ctx) {
  const { sql, redis, twoStep, issuer, allowSignup, authed, me, record } = ctx;
  /**
   * Whether this session's administrator must set up a second step, and until when their rights
   * keep working without it (the web app shows a banner; see auth/two-factor.ts).
   */
  app.get("/v1/me/two-factor/required", authed, async (req): Promise<TwoFactorRequirement> => {
    const user = req.user;
    const accountId = await accountIdOf(sql, user);
    if (!accountId || user.via || (user.sso && user.sso === user.tid)) return { deadline: null, paused: false };
    // Only an organisation's administrators have the duty: the platform's team are the console's people (ADR 0450).
    if (!user.tid || !hasDuty(user)) return { deadline: null, paused: false };
    const [u] = await sql<
      { adminSince: Date | null; globalAdminSince: Date | null }[]
    >`select admin_since, global_admin_since from users where id = ${user.sub}`;
    const deadline = await twoFactorDeadline(
      sql,
      allowSignup,
      accountId,
      u?.adminSince ?? null,
      u?.globalAdminSince ?? null,
    );
    return { deadline: deadline?.toISOString() ?? null, paused: !!deadline && deadline.getTime() < Date.now() };
  });

  // ── Authenticator app (TOTP) ────────────────────────────────────────────

  /** Starts setup: a fresh secret, kept aside until a first code proves the app has it. */
  app.post("/v1/me/two-factor/setup", authed, async (req) => {
    const a = await me(req.user);
    if (a.totpEnabledAt) throw new HttpError(409, "two_factor_on", "two-step sign-in is already on");
    const secret = newTotpSecret();
    await redis.set(`totp:setup:${a.id}`, secret, "EX", SETUP_TTL);
    const out: TotpSetup = { secret, uri: totpUri(secret, a.email, issuer) };
    return out;
  });

  app.post("/v1/me/two-factor/enable", authed, async (req) => {
    const { code } = parseBody(SecondFactorCodeRequest, req.body);
    const a = await me(req.user);
    await limit(redis, `mfa:${a.id}`, 10, 15 * 60);
    const secret = await redis.get(`totp:setup:${a.id}`);
    if (!secret) throw new HttpError(400, "mfa_expired", "setup took too long; start again");
    const step = verifyTotp(secret, code);
    if (step === null) throw wrongCode();
    await redis.set(`totp:used:${a.id}:${step}`, "1", "EX", 120);
    await sql`update accounts set totp_secret = ${twoStep.seal(a.id, secret)}, totp_enabled_at = now() where id = ${a.id}`;
    // Administrator rights paused for want of a second step work again right away.
    forgetTwoFactor();
    const recoveryCodes = await twoStep.newRecoveryCodes(a.id);
    await record(req.user, "user.two_factor_enabled");
    await redis.del(`totp:setup:${a.id}`);
    const out: RecoveryCodes = { recoveryCodes };
    return out;
  });

  app.post("/v1/me/two-factor/disable", authed, async (req, reply) => {
    const { code } = parseBody(SecondFactorCodeRequest, req.body);
    const a = await me(req.user);
    if (!a.totpEnabledAt) return reply.status(204).send();
    await twoStep.confirm(a, code);
    await sql.begin(async (tx) => {
      await tx`update accounts set totp_secret = null, totp_enabled_at = null where id = ${a.id}`;
      await tx`delete from recovery_codes where account_id = ${a.id}`;
    });
    await record(req.user, "user.two_factor_disabled");
    return reply.status(204).send();
  });

  app.post("/v1/me/two-factor/recovery-codes", authed, async (req) => {
    const { code } = parseBody(SecondFactorCodeRequest, req.body);
    const a = await me(req.user);
    if (!a.totpEnabledAt) throw new HttpError(409, "two_factor_off", "switch on two-step sign-in first");
    await twoStep.confirm(a, code);
    const recoveryCodes = await twoStep.newRecoveryCodes(a.id);
    await record(req.user, "user.recovery_codes_renewed");
    const out: RecoveryCodes = { recoveryCodes };
    return out;
  });
}

/** Passkeys: registration options, adding (with the email notice), renaming and removing. */
function registerPasskeys(app: FastifyInstance, ctx: Ctx) {
  const { sql, twoStep, passkeys, mailer, webUrl, issuer, authed, me, record } = ctx;
  // ── Passkeys ────────────────────────────────────────────────────────────

  app.post("/v1/me/passkeys/options", authed, async (req) => {
    const { code, grant, device } = parseBody(PasskeyRegistrationOptionsRequest, req.body);
    const a = await me(req.user);
    await twoStep.confirmOrGrant(a, code, grant);
    // An email may have several accounts (ADR 0023): the passkey's name says which one it opens.
    const [org] = a.tenantId ? await sql<{ name: string }[]>`select name from tenants where id = ${a.tenantId}` : [];
    const out: PasskeyOptions = await passkeys.registrationOptions(
      org ? { ...a, email: `${a.email} (${org.name})` } : a,
      { device },
    );
    return out;
  });

  /** Every new passkey is told to the person by email: a passkey someone else added is a way in (ADR 0225). */
  const tellNewPasskey = async (a: AccountRow, name: string) => {
    const [org] = a.tenantId ? await sql<{ name: string }[]>`select name from tenants where id = ${a.tenantId}` : [];
    const mail = renderMail("passkey_added", a.locale, a.email, {
      name: a.name,
      organisation: org?.name ?? issuer,
      topic: name,
      link: `${webUrl}/account#security`,
      ...(a.tenantId ? { tenantId: a.tenantId } : {}),
    });
    await mailer.send(mail);
  };

  app.post("/v1/me/passkeys", authed, async (req, reply) => {
    const body = parseBody(AddPasskeyRequest, req.body);
    const a = await me(req.user);
    const cred = await passkeys.verifyRegistration(a.id, body.challengeId, body.response);
    try {
      const [row] = await sql<PasskeyRow[]>`
        insert into passkeys (account_id, credential_id, public_key, counter, transports, name, backed_up, rp_id)
        values (${a.id}, ${cred.credentialId}, ${cred.publicKey}, ${cred.counter}, ${cred.transports}, ${body.name ?? "Passkey"}, ${cred.backedUp}, ${cred.rpId})
        returning *
      `;
      forgetTwoFactor();
      await record(req.user, "user.passkey_added", { passkey: row!.id });
      await tellNewPasskey(a, row!.name).catch((err) => req.log.warn({ err }, "new passkey notice failed"));
      return reply.status(201).send(toPasskeyInfo(row!));
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "passkey_exists", "this passkey is already registered");
      throw err;
    }
  });

  app.patch("/v1/me/passkeys/:id", authed, async (req) => {
    const id = passkeyId(req);
    const { name } = parseBody(RenamePasskeyRequest, req.body);
    const a = await me(req.user);
    const [row] = await sql<
      PasskeyRow[]
    >`update passkeys set name = ${name} where id = ${id} and account_id = ${a.id} returning *`;
    if (!row) throw new HttpError(404, "not_found", "passkey not found");
    return toPasskeyInfo(row);
  });

  app.delete("/v1/me/passkeys/:id", authed, async (req, reply) => {
    const id = passkeyId(req);
    const a = await me(req.user);
    const [gone] = await sql`delete from passkeys where id = ${id} and account_id = ${a.id} returning id`;
    if (gone) await record(req.user, "user.passkey_removed", { passkey: id });
    return reply.status(204).send();
  });
}
