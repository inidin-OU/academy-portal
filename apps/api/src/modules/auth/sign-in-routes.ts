/** Signing in: the methods, email and password, one-time links, invitations. */
import { organisationWithNotice } from "../privacy-notices/shared.js";
import {
  AcceptInviteRequest,
  LoginRequest,
  ResetPasswordRequest,
  TokenRequest,
  unmetPasswordRules,
  type InvitationInfo,
} from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { filterIdentity, splitName } from "../../hr/identity.js";
import { misdirected } from "../../cells/directory.js";
import { hashPassword, passwordProblem, verifyPassword } from "../../auth/passwords.js";
import { consumeAuthToken, createAccountToken, peekAuthToken } from "../../auth/tokens.js";
import { clearLimit, limit } from "../../auth/ratelimit.js";
import { createLink } from "../../auth/invitations.js";
import { loadUser, type UserRow } from "../../auth/session.js";
import { companionOnly } from "../../companion/home.js";
import { platformAudit } from "../../auth/platform.js";
import { accountsByEmail, loadAccount, memberships, revokeEveryToken, type AccountRow } from "../../auth/accounts.js";
import { revokeAccount } from "../../auth/plugin.js";

import { invalidCredentials, badLink, now, type AuthContext } from "./context.js";

export function getAuthMethodsRoute(c: AuthContext) {
  const { app, methods } = c;
  app.get("/v1/auth/methods", () => methods());
}

// ── Email + password ────────────────────────────────────────────────────
export function postAuthLoginRoute(c: AuthContext) {
  const { app, sql, redis, config, identities, mail, remoteCell, entry, tenantIdOf, signInTo, choices } = c;
  app.post("/v1/auth/login", async (req, reply) => {
    const body = parseBody(LoginRequest, req.body);
    const key = identities.hash(body.email);
    await limit(redis, `login:${key}`, 10, 15 * 60);
    await limit(redis, `login-ip:${req.ip}`, 100, 15 * 60);
    // One email may have several accounts (ADR 0023): on an organisation's page its own, else all.
    const tenantId = await tenantIdOf(body.tenantSlug);
    const candidates =
      body.tenantSlug && !tenantId ? [] : await accountsByEmail(sql, body.email, { tenantId, platform: body.platform });
    // Same work with or without an account, so response times don't reveal which emails have one.
    const opened: AccountRow[] = [];
    if (!candidates.length) await verifyPassword(body.password, null);
    for (const a of candidates) if (await verifyPassword(body.password, a.passwordHash)) opened.push(a);
    if (!opened.length) {
      // The account may live in another region's cell: send the client there.
      const remote = candidates.length ? undefined : await remoteCell(body.email);
      if (remote) return reply.status(421).send(misdirected(remote));
      throw invalidCredentials();
    }
    // The same password opens several accounts: the person picks one (they proved the password for each).
    if (opened.length > 1 && !tenantId)
      throw new HttpError(409, "choose_account", "this email and password open several accounts: choose one", {
        accounts: await choices(opened),
      });
    const account = opened[0]!;
    // A start password set by an administrator opens no session, only the page to choose an own one.
    // It leads into that administrator's organisation (the sign-in is used there alone), joined or not
    // yet; a platform account (the platform's team) chooses it for the account itself.
    if (account.passwordChangeRequired) {
      const kept = await companionOnly(sql, account.id);
      const target =
        (await entry(account, body.tenantSlug)) ??
        (await memberships(sql, account.id)).find(
          (m) => !kept.has(m.id) && (!body.tenantSlug || m.tenantSlug === body.tenantSlug),
        );
      const link = target
        ? (await createLink(mail, "reset", { tenantId: target.tenantId, userId: target.id }))?.link
        : `/auth/reset#token=${encodeURIComponent(await createAccountToken(sql, config.cell.id, { accountId: account.id, purpose: "reset" }))}`;
      if (link) {
        const page = new URL(link, config.webUrl);
        throw new HttpError(409, "password_change_required", "choose your own password first", {
          link: `${page.pathname}${page.hash}`,
        });
      }
    }
    // Passwords chosen before the current rules still work; the web app asks for a new one.
    const result = await signInTo(account, {
      tenantSlug: body.tenantSlug,
      passwordOutdated: unmetPasswordRules(body.password).length > 0,
    });
    if (!result) throw invalidCredentials();
    await clearLimit(redis, `login:${key}`);
    return result;
  });
}

export function postAuthMagicLinkRoute(c: AuthContext) {
  const { app, sendLinks } = c;
  app.post("/v1/auth/magic-link", (req, reply) => sendLinks("magic")(req, reply));
}

export function postAuthPasswordResetRoute(c: AuthContext) {
  const { app, sendLinks } = c;
  app.post("/v1/auth/password-reset", (req, reply) => sendLinks("reset")(req, reply));
}

export function postAuthMagicLinkVerifyRoute(c: AuthContext) {
  const { app, sql, twoStep, settings, methodOff, guard, signInTo, routeToken, provenPlatform, accountOf } = c;
  app.post("/v1/auth/magic-link/verify", async (req, reply) => {
    const { token } = parseBody(TokenRequest, req.body);
    if (routeToken(token, reply)) return reply;
    if (!(await settings()).magicLink) throw methodOff();
    const row = await consumeAuthToken(sql, token, "magic");
    if (row?.accountId) {
      // A link for the account itself (no organisation yet).
      const found = await loadAccount(sql, row.accountId);
      const account = found && (await provenPlatform(found));
      const result = account && (await signInTo(account));
      if (!result) throw badLink();
      return result;
    }
    const user = row?.userId ? await loadUser(sql, row.userId) : null;
    const found = await accountOf(user);
    if (!user || !found) throw badLink();
    const account = await provenPlatform(found);
    await guard(account, user);
    return twoStep.signIn(account, user);
  });
}

export function postAuthPasswordResetConfirmRoute(c: AuthContext) {
  const { app, sql, redis, twoStep, guard, signInTo, routeToken, proven, accountOf } = c;
  app.post("/v1/auth/password-reset/confirm", async (req, reply) => {
    const body = parseBody(ResetPasswordRequest, req.body);
    if (routeToken(body.token, reply)) return reply;
    const pending = await peekAuthToken(sql, body.token, "reset");
    const user = pending?.userId ? await loadUser(sql, pending.userId) : null;
    const account = pending?.accountId ? await loadAccount(sql, pending.accountId) : await accountOf(user);
    if (!account || (pending?.userId && !user)) throw badLink();
    const problem = passwordProblem(body.password, account.email);
    if (problem) throw new HttpError(400, problem, "choose a less guessable password");
    const hash = await hashPassword(body.password);
    const used = user
      ? await withTenant(sql, { tenantId: user.tenantId }, async (tx) => {
          if (!(await consumeAuthToken(tx, body.token, "reset"))) return false;
          await audit(tx, {
            tenantId: user.tenantId,
            actorId: user.id,
            action: "user.password_reset",
            target: `user:${user.id}`,
          });
          return true;
        })
      : !!(await consumeAuthToken(sql, body.token, "reset")) &&
        (await platformAudit(sql, {
          actorId: account.id,
          action: "user.password_reset",
          target: `account:${account.id}`,
        }),
        true);
    if (!used) throw badLink();
    await proven(account);
    await sql`update accounts set password_hash = ${hash}, password_changed_at = now(), password_change_required = false where id = ${account.id}`;
    // Everyone holding the old password is signed out, in every organisation; this session starts fresh.
    await revokeAccount(redis, account.id, now());
    await revokeEveryToken(sql, account.id);
    // A reset link proves the mailbox, not the second factor.
    const fresh = (await loadAccount(sql, account.id))!;
    if (user) await guard(fresh, user);
    return user ? twoStep.signIn(fresh, user) : (await signInTo(fresh))!;
  });
}

// ── Invitations ─────────────────────────────────────────────────────────
export function getAuthInviteRoute(c: AuthContext) {
  const { app, sql, methods, routeToken } = c;
  app.get("/v1/auth/invite", async (req, reply) => {
    const { token } = parseBody(TokenRequest, req.query);
    if (routeToken(token, reply)) return reply;
    const row = await peekAuthToken(sql, token, "invite");
    const user = row?.userId ? await loadUser(sql, row.userId) : null;
    if (!user) throw badLink();
    const [info] = await sql<{ organisation: string; invitedBy: string | null }[]>`
      select t.name as organisation,
        (select u.name from audit_log a join users u on u.id = a.actor_id
         where a.tenant_id = t.id and a.action = 'user.invited' and a.target = ${`user:${user.id}`}
         order by a.seq desc limit 1) as invited_by
      from tenants t where t.id = ${user.tenantId}
    `;
    const notice = await organisationWithNotice(sql, user.tenantId);
    const out: InvitationInfo = {
      email: user.email,
      name: user.name,
      organisation: info!.organisation,
      invitedBy: info!.invitedBy,
      methods: await methods(),
      privacy: { slug: notice?.ref.slug ?? "", source: notice?.ref.privacy ?? null, html: notice?.html ?? null },
    };
    return out;
  });
}

export function postAuthInviteAcceptRoute(c: AuthContext) {
  const { app, sql, redis, twoStep, guard, routeToken, proven, accountOf } = c;
  app.post("/v1/auth/invite/accept", async (req, reply) => {
    const body = parseBody(AcceptInviteRequest, req.body);
    if (routeToken(body.token, reply)) return reply;
    const pending = await peekAuthToken(sql, body.token, "invite");
    const user = pending?.userId ? await loadUser(sql, pending.userId) : null;
    const account = await accountOf(user);
    if (!user || !account) throw badLink();
    const problem = passwordProblem(body.password, account.email);
    if (problem) throw new HttpError(400, problem, "choose a less guessable password");
    const hash = await hashPassword(body.password);
    const updated = await withTenant(sql, { tenantId: user.tenantId }, async (tx) => {
      await tx`select id from tenants where id=${user.tenantId} for update`;
      const [current] = await tx<UserRow[]>`select * from users where id=${user.id}`;
      if (!current || current.erasedAt) return null;
      if (!(await consumeAuthToken(tx, body.token, "invite"))) return null;
      const names = await filterIdentity(tx, user.id, current, splitName(body.name ?? current.name), "scim");
      const firstName = names.firstName ?? current.firstName,
        lastName = names.lastName ?? current.lastName;
      const [u] = await tx<UserRow[]>`update users set first_name=${firstName},last_name=${lastName},
        name=${[firstName, lastName].join(" ").trim()} where id=${user.id} returning *`;
      await audit(tx, {
        tenantId: user.tenantId,
        actorId: user.id,
        action: "user.invite_accepted",
        target: `user:${user.id}`,
        details: { method: "password" },
      });
      return u!;
    });
    if (!updated) throw badLink();
    // The invitation proves the mailbox: the password becomes the account's, in every organisation.
    await proven(account);
    await sql`update accounts set password_hash = ${hash}, password_changed_at = now(), password_change_required = false where id = ${account.id}`;
    if (account.passwordHash) {
      await revokeAccount(redis, account.id, now());
      await revokeEveryToken(sql, account.id);
    }
    const fresh = (await loadAccount(sql, account.id))!;
    await guard(fresh, updated);
    return twoStep.signIn(fresh, updated);
  });
}
