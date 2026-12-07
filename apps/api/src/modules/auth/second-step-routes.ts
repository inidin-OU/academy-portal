/** The second step, passkeys, and switching organisations. */
import {
  MfaVerifyRequest,
  PasskeySignInOptionsRequest,
  PasskeySignInRequest,
  SwitchOrganisationRequest,
  type MyOrganisation,
} from "@academy/contracts";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { misdirected } from "../../cells/directory.js";
import { limit } from "../../auth/ratelimit.js";
import {
  accountIdOf,
  accountsByEmail,
  companySignInRequired,
  enterable,
  loadAccount,
  mayEnter,
} from "../../auth/accounts.js";
import { forbidden } from "../../errors.js";

import { type AuthContext } from "./context.js";

// ── Second step and passkeys ────────────────────────────────────────────
export function postAuthMfaVerifyRoute(c: AuthContext) {
  const { app, redis, twoStep } = c;
  app.post("/v1/auth/mfa/verify", async (req) => {
    const body = parseBody(MfaVerifyRequest, req.body);
    await limit(redis, `mfa-ip:${req.ip}`, 50, 15 * 60);
    return twoStep.complete(body.ticket, body.code);
  });
}

export function postAuthPasskeyOptionsRoute(c: AuthContext) {
  const { app, sql, redis, twoStep, passkeys, settings, methodOff, remoteCell } = c;
  app.post("/v1/auth/passkey/options", async (req, reply) => {
    const { email, ticket, related } = parseBody(PasskeySignInOptionsRequest, req.body);
    if (!(await settings()).passkeys) throw methodOff();
    await limit(redis, `passkey-ip:${req.ip}`, 60, 15 * 60);
    // Passkeys are stored in the account's cell: send the client there.
    const remote = email && !(await accountsByEmail(sql, email)).length ? await remoteCell(email) : null;
    if (remote) return reply.status(421).send(misdirected(remote));
    return passkeys.signInOptions({ email, related, accountId: ticket ? await twoStep.ticketAccount(ticket) : null });
  });
}

export function postAuthPasskeyVerifyRoute(c: AuthContext) {
  const { app, sql, redis, twoStep, passkeys, issue, issueAccount, settings, methodOff, entry, noEntry } = c;
  app.post("/v1/auth/passkey/verify", async (req) => {
    const body = parseBody(PasskeySignInRequest, req.body);
    if (!(await settings()).passkeys) throw methodOff();
    await limit(redis, `passkey-ip:${req.ip}`, 60, 15 * 60);
    const passkey = await passkeys.verifySignIn(body.challengeId, body.response);
    const account = await loadAccount(sql, passkey.accountId);
    // A passkey is a complete sign-in: no second step.
    if (!account) throw new HttpError(400, "passkey_unknown", "this passkey isn't registered here");
    const target = await entry(account);
    if (!target && account.tenantId) throw await noEntry(account);
    const session = target ? await issue(target) : await issueAccount(account);
    // A passkey from another device (the phone): adding one for this device needs no code (ADR 0225).
    return { ...session, ...(await twoStep.passkeyGrant(account)) };
  });
}

export function getMeOrganisationsRoute(c: AuthContext) {
  const { app, sql, ssoStartUrl, lockedFor, mine } = c;
  app.get("/v1/me/organisations", mine, async (req) => {
    const accountId = await accountIdOf(sql, req.user);
    const a = accountId ? await loadAccount(sql, accountId) : null;
    const all = a ? await enterable(sql, a) : [];
    const locked = a ? await lockedFor(a) : new Map<string, string>();
    const organisations: MyOrganisation[] = all.map((m) => ({
      slug: m.tenantSlug,
      name: m.tenantName,
      roles: m.roles,
      current: m.tenantId === req.user.tid,
      // Entered through the organisation's company sign-in.
      ...(!mayEnter(m, locked, req.user.sso) ? { companySignIn: ssoStartUrl(locked.get(m.tenantId)!, a!.email) } : {}),
    }));
    return { organisations };
  });
}

/** Enters another of the person's organisations, or the platform, without signing in again. */
export function postAuthSwitchRoute(c: AuthContext) {
  const { app, sql, issue, issueAccount, lockedFor, mine } = c;
  app.post("/v1/auth/switch", mine, async (req) => {
    const { tenantSlug } = parseBody(SwitchOrganisationRequest, req.body);
    // Access tokens (MCP) stay in their organisation; sessions from before accounts sign in again.
    if (req.user.via) throw forbidden();
    const a = req.user.acc ? await loadAccount(sql, req.user.acc) : null;
    if (!a) throw new HttpError(409, "sign_in_again", "sign in again to switch organisations");
    // Without one: the account itself (students between organisations, platform administrators).
    if (!tenantSlug) {
      // An organisation's own account has no session outside it.
      if (a.tenantId)
        throw new HttpError(409, "organisation_account", "this account belongs to its organisation alone");
      return issueAccount(a);
    }
    const target = (await enterable(sql, a)).find((m) => m.tenantSlug === tenantSlug);
    if (!target) throw notFound("organisation");
    if (!mayEnter(target, await lockedFor(a), req.user.sso)) throw companySignInRequired();
    return issue(target, { sso: req.user.sso === target.tenantId });
  });
}
