import type { FastifyInstance } from "fastify";
import { openAuth, type Deps, badLink, type AuthContext } from "./context.js";
import {
  getAuthMethodsRoute,
  postAuthLoginRoute,
  postAuthMagicLinkRoute,
  postAuthPasswordResetRoute,
  postAuthMagicLinkVerifyRoute,
  postAuthPasswordResetConfirmRoute,
  getAuthInviteRoute,
  postAuthInviteAcceptRoute,
} from "./sign-in-routes.js";
import { getAuthOauthStartRoute, postAuthOauthLinkRoute, getAuthOauthCallbackRoute } from "./oauth-routes.js";
import {
  postAuthMfaVerifyRoute,
  postAuthPasskeyOptionsRoute,
  postAuthPasskeyVerifyRoute,
  getMeOrganisationsRoute,
  postAuthSwitchRoute,
} from "./second-step-routes.js";
import {
  getMeAccountRoute,
  patchMeRoute,
  putMePasswordRoute,
  deleteMeConnectionsRoute,
  postMeSignOutEverywhereRoute,
} from "./account-routes.js";
import { writeAge } from "../age/routes.js";
import { ResetPasswordRequest, SignupAccountRequest } from "@academy/contracts";
import { HttpError, parseBody } from "../../errors.js";
import { misdirected } from "../../cells/directory.js";
import { hashPassword, passwordProblem } from "../../auth/passwords.js";
import { consumeAuthToken, peekAuthToken } from "../../auth/tokens.js";
import { limit } from "../../auth/ratelimit.js";
import { betaCodeInvalid, checkBetaCode, spendBetaCode } from "../../auth/beta-codes.js";
import { sendAccountLink, sendLink } from "../../auth/invitations.js";
import { platformAudit } from "../../auth/platform.js";
import { accountByEmail, loadAccount, type AccountRow } from "../../auth/accounts.js";

/**
 * Sign-in (HLD §18.1): email + password, one-time email links, Google, Microsoft or GitHub
 * accounts, and passkeys. They all sign in the account (the person); the session then enters one
 * of their organisations (the one asked for, else the one used last) and the person can switch
 * between them without signing in again. Responses never reveal whether an address has an
 * account, except through a successful sign-in. People who switched on two-step sign-in confirm
 * every sign-in except a passkey with a code from their authenticator app (auth/mfa.ts).
 */
export async function authRoutes(app: FastifyInstance, deps: Deps) {
  const c = openAuth(app, deps);
  getAuthMethodsRoute(c);
  postAuthLoginRoute(c);
  postAuthMagicLinkRoute(c);
  postAuthPasswordResetRoute(c);
  postAuthMagicLinkVerifyRoute(c);
  postAuthPasswordResetConfirmRoute(c);
  postAccountsRoute(c);
  postAccountsConfirmRoute(c);
  getAuthInviteRoute(c);
  postAuthInviteAcceptRoute(c);
  getAuthOauthStartRoute(c);
  postAuthOauthLinkRoute(c);
  getAuthOauthCallbackRoute(c);
  postAuthMfaVerifyRoute(c);
  postAuthPasskeyOptionsRoute(c);
  postAuthPasskeyVerifyRoute(c);
  getMeOrganisationsRoute(c);
  postAuthSwitchRoute(c);
  getMeAccountRoute(c);
  patchMeRoute(c);
  putMePasswordRoute(c);
  deleteMeConnectionsRoute(c);
  postMeSignOutEverywhereRoute(c);
}

// ── Students and mentees sign up on the platform, without an organisation ──
/**
 * Starts an account: name and email now, the password once the person confirms the email from the
 * link we send. An email that already has an account gets a sign-in link instead. Same answer
 * either way, so nobody learns which emails have an account.
 */
function postAccountsRoute(c: AuthContext) {
  const { app, sql, redis, identities, mail, settings, remoteCell, entry } = c;
  app.post("/v1/accounts", async (req, reply) => {
    const body = parseBody(SignupAccountRequest, req.body);
    const s = await settings();
    if (!s.signupStudents) throw new HttpError(403, "signup_disabled", "self-service signup is disabled");
    const email = body.email.toLowerCase();
    await limit(redis, `welcome:${identities.hash(email)}`, 5, 15 * 60);
    await limit(redis, `welcome-ip:${req.ip}`, 30, 15 * 60);
    // The closed beta (ADR 0401): checked before anything else, so the answer says nothing about the email.
    const betaCode = s.betaMode ? await checkBetaCode(sql, redis, req.ip, body.betaCode) : null;
    const existing = await accountByEmail(sql, email);
    if (existing) {
      const target = await entry(existing);
      if (target) await sendLink(mail, "magic", { tenantId: target.tenantId, userId: target.id, locale: body.locale });
      else await sendAccountLink(mail, "magic", existing, body.locale);
      return reply.status(202).send({ ok: true });
    }
    // Another region's cell may know this email already.
    const remote = await remoteCell(email);
    if (remote) return reply.status(421).send(misdirected(remote));
    // A new account spends the beta code with it, in one go: a code opens one registration (an email
    // that has an account already only gets its sign-in link, and the code stays open).
    const created = await sql.begin(async (tx) => {
      const [row] = await tx<AccountRow[]>`
        insert into accounts (email, name, locale) values (${email}, ${body.name}, ${body.locale ?? null})
        on conflict (email) where tenant_id is null do nothing
        returning *
      `;
      if (row && betaCode && !(await spendBetaCode(tx, betaCode, { usedFor: "student", accountId: row.id })))
        throw betaCodeInvalid();
      return row;
    });
    if (created) {
      // They confirmed being 18 or over (ADR 0216); else they are asked when they first use the AI.
      if (body.adult)
        await writeAge(
          sql,
          { accountId: created.id, userId: null, scope: "platform", tenantId: null },
          { self: "18_plus" },
        );
      await sendAccountLink(mail, "welcome", created, body.locale);
    }
    return reply.status(202).send({ ok: true });
  });
}

/** The welcome link: proves the mailbox, sets the password, and signs the person in. */
function postAccountsConfirmRoute(c: AuthContext) {
  const { app, sql, signInTo, routeToken, proven } = c;
  app.post("/v1/accounts/confirm", async (req, reply) => {
    const body = parseBody(ResetPasswordRequest, req.body);
    if (routeToken(body.token, reply)) return reply;
    const pending = await peekAuthToken(sql, body.token, "welcome");
    const account = pending?.accountId ? await loadAccount(sql, pending.accountId) : null;
    if (!account) throw badLink();
    const problem = passwordProblem(body.password, account.email);
    if (problem) throw new HttpError(400, problem, "choose a less guessable password");
    const hash = await hashPassword(body.password);
    if (!(await consumeAuthToken(sql, body.token, "welcome"))) throw badLink();
    await proven(account);
    await sql`update accounts set password_hash = ${hash}, password_changed_at = now(), password_change_required = false where id = ${account.id}`;
    await platformAudit(sql, { actorId: account.id, action: "account.created", target: `account:${account.id}` });
    return (await signInTo((await loadAccount(sql, account.id))!))!;
  });
}
