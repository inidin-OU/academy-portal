/** Google, Microsoft and GitHub: starting, linking and the callback. */
import { isUniqueViolation, withTenant } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { consumeAuthToken, peekAuthToken } from "../../auth/tokens.js";
import { loadUser } from "../../auth/session.js";
import { accountIdOf, accountsByEmail, loadAccount, mayEnter, type AccountRow } from "../../auth/accounts.js";
import { type OAuthProfile } from "../../auth/oauth.js";

import type { OAuthProvider } from "@academy/contracts";
import { badLink, signInFragment, type AuthContext, type OAuthState } from "./context.js";

export function getAuthOauthStartRoute(c: AuthContext) {
  const { app, sql, routeToken, toWeb, providerParam, beginOAuth } = c;
  app.get("/v1/auth/oauth/:provider/start", async (req, reply) => {
    const provider = await providerParam(req);
    const q = req.query as { intent?: string; token?: string };
    if (q.intent === "invite") {
      if (!q.token) throw badLink();
      if (routeToken(q.token, reply)) return reply;
      const row = await peekAuthToken(sql, q.token, "invite");
      const user = row?.userId ? await loadUser(sql, row.userId) : null;
      if (!user) return reply.redirect(toWeb("/login", { error: "invalid_link" }), 302);
      return reply.redirect(await beginOAuth(provider, { intent: "invite", inviteToken: q.token }, user.email), 302);
    }
    return reply.redirect(await beginOAuth(provider, { intent: "login" }), 302);
  });
}

/** Connects a Google, Microsoft or GitHub account to the signed-in person (Account settings). */
export function postAuthOauthLinkRoute(c: AuthContext) {
  const { app, sql, providerParam, beginOAuth } = c;
  app.post("/v1/auth/oauth/:provider/link", { preHandler: [app.authenticateAccount] }, async (req) => {
    const provider = await providerParam(req);
    const accountId = await accountIdOf(sql, req.user);
    if (!accountId) throw new HttpError(409, "no_account", "sign-in settings are managed by your learning platform");
    return {
      url: await beginOAuth(provider, {
        intent: "link",
        accountId,
        ...(req.user.tid ? { userId: req.user.sub, tenantId: req.user.tid } : {}),
      }),
    };
  });
}

/** A provider's callback for a link: the identity joins the signed-in account. */
async function linkLanding(
  c: AuthContext,
  provider: OAuthProvider,
  state: OAuthState,
  profile: OAuthProfile,
): Promise<string> {
  const { linkIdentity, toWeb } = c;
  await linkIdentity(
    state.accountId!,
    state.userId && state.tenantId ? { id: state.userId, tenantId: state.tenantId } : null,
    provider,
    profile,
  );
  return toWeb("/account", { connected: provider });
}

/** A provider's callback for an invitation: holding the link proves the address, the account gets this sign-in. */
async function inviteLanding(
  c: AuthContext,
  provider: OAuthProvider,
  state: OAuthState,
  profile: OAuthProfile,
): Promise<string> {
  const { sql, twoStep, toWeb, accountOf, proven, lockedFor, linkIdentity } = c;
  // Holding the invitation link proves the address; the account becomes this person's sign-in.
  const pending = await peekAuthToken(sql, state.inviteToken!, "invite");
  const user = pending?.userId ? await loadUser(sql, pending.userId) : null;
  const account = await accountOf(user);
  if (!user || !account || !(await consumeAuthToken(sql, state.inviteToken!, "invite")))
    return toWeb("/login", { error: "invalid_link" });
  const owner = await proven(account);
  if (!mayEnter(user, await lockedFor(owner))) return toWeb("/login", { error: "company_sign_in" });
  await linkIdentity(owner.id, user, provider, profile);
  await withTenant(sql, { tenantId: user.tenantId }, (tx) =>
    audit(tx, {
      tenantId: user.tenantId,
      actorId: user.id,
      action: "user.invite_accepted",
      target: `user:${user.id}`,
      details: { method: provider },
    }),
  );
  return toWeb("/auth/callback", signInFragment(await twoStep.signIn((await loadAccount(sql, owner.id))!, user)));
}

/** A provider's callback for a sign-in: the connected account, else the single one with the verified address. */
async function signInLanding(c: AuthContext, provider: OAuthProvider, profile: OAuthProfile): Promise<string> {
  const { sql, toWeb, entry, provenPlatform, signInTo, remoteCell, linkIdentity } = c;
  // Sign-in: the account this identity is connected to, else the one with the provider-verified email.
  const [linked] = await sql<AccountRow[]>`
      select a.* from user_identities i join accounts a on a.id = i.account_id
      where i.provider = ${provider} and i.subject = ${profile.subject}
    `;
  let account: AccountRow | null = linked ?? null;
  if (!account && profile.email && profile.emailVerified) {
    // One email may have several accounts (ADR 0023): only a single one that can sign in is meant.
    const open: AccountRow[] = [];
    for (const a of await accountsByEmail(sql, profile.email)) if (!a.tenantId || (await entry(a))) open.push(a);
    if (open.length > 1) return toWeb("/login", { error: "choose_account" });
    account = open[0] ? await provenPlatform(open[0]) : null;
  }
  const result = account && (await signInTo(account));
  if (!account || !result) {
    const remote = !account && profile.email && profile.emailVerified ? await remoteCell(profile.email) : undefined;
    if (remote) return toWeb("/login", { error: "other_region", cell: remote.apiUrl, provider });
    return toWeb("/login", { error: provider === "microsoft" && !linked ? "microsoft_not_connected" : "no_account" });
  }
  // From now on this identity is one of the account's sign-ins.
  if (!linked) await linkIdentity(account.id, await entry(account), provider, profile);
  return toWeb("/auth/callback", signInFragment(result));
}

export function getAuthOauthCallbackRoute(c: AuthContext) {
  const { app, redis, oauth, redirectUri, toWeb, providerParam } = c;
  app.get("/v1/auth/oauth/:provider/callback", async (req, reply) => {
    const provider = await providerParam(req);
    const q = req.query as { code?: string; state?: string; error?: string };
    const raw = q.state ? await redis.getdel(`oauth:state:${q.state}`) : null;
    if (!raw) return reply.redirect(toWeb("/login", { error: "oauth_expired" }), 302);
    const state = JSON.parse(raw) as OAuthState;
    const back = state.intent === "link" ? "/account" : "/login";
    if (q.error || !q.code) return reply.redirect(toWeb(back, { error: "oauth_cancelled" }), 302);
    if (state.provider !== provider) return reply.redirect(toWeb(back, { error: "oauth_failed" }), 302);

    let profile: OAuthProfile;
    try {
      profile = await oauth.profile(provider, {
        code: q.code,
        verifier: state.verifier,
        redirectUri: redirectUri(provider),
      });
    } catch (err) {
      req.log.warn({ err, provider }, "oauth sign-in failed");
      return reply.redirect(toWeb(back, { error: "oauth_failed" }), 302);
    }

    try {
      const to =
        state.intent === "link"
          ? await linkLanding(c, provider, state, profile)
          : state.intent === "invite"
            ? await inviteLanding(c, provider, state, profile)
            : await signInLanding(c, provider, profile);
      return reply.redirect(to, 302);
    } catch (err) {
      if (isUniqueViolation(err)) return reply.redirect(toWeb(back, { error: "oauth_in_use" }), 302);
      throw err;
    }
  });
}
