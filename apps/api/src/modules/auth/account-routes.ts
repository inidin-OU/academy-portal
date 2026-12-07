/** The signed-in person's own account. */
import { policyForSubject, subjectOf } from "../../policy/learner.js";
import { revokeAccountTokens, revokeAllTokens } from "../mcp/tokens.js";
import { ChangePasswordRequest, OAuthProvider, UpdateMeRequest } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { notifyRecipients, type NoticeMember } from "../../compliance/recipients.js";
import { filterIdentity, splitName } from "../../hr/identity.js";
import { hashPassword, passwordProblem, verifyPassword } from "../../auth/passwords.js";
import { limit } from "../../auth/ratelimit.js";
import { loadUser, type UserRow } from "../../auth/session.js";
import { profileHolder } from "../../companion/home.js";
import { recordForSession } from "../../auth/platform.js";
import { accountIdOf, loadAccount, memberships, revokeEveryToken } from "../../auth/accounts.js";
import { revokeAccount, revokeTokens } from "../../auth/plugin.js";
import { setPersonZone } from "../../time/person-zone.js";

import { now, type AuthContext } from "./context.js";

export function getMeAccountRoute(ctx: AuthContext) {
  const { app, sql, config, mine, accountOnly, account } = ctx;
  app.get("/v1/me/account", mine, async (req) => {
    const base = req.user.tid ? await account(req.user.sub, req.user.tid) : await accountOnly(req.user.acc!);
    const policy = await policyForSubject(sql, await subjectOf(sql, req.user));
    const info = {
      ...base,
      apiBase: new URL(config.cell.apiUrl).origin,
      learner: {
        ageGroup: policy.ageGroup,
        minor: policy.minor,
        aiAllowed: policy.ai.allowed,
        contentCheck: policy.contentCheck,
      },
    };
    // Through which app or agent (ADR 0348): "via Learning Companion" for the person and support.
    if (!req.user.oc) return info;
    const [c] = await sql<
      { id: string; name: string; firstParty: boolean }[]
    >`select id, name, first_party from oauth_clients where id = ${req.user.oc}`;
    return c
      ? {
          ...info,
          connection: { clientId: c.id, name: c.name, firstParty: c.firstParty, scopes: req.user.scp ?? ["mcp"] },
        }
      : info;
  });
}

export function patchMeRoute(c: AuthContext) {
  const { app, sql, config, mailer, mine, academy, accountOnly, account } = c;
  app.patch("/v1/me", mine, async (req) => {
    const body = parseBody(UpdateMeRequest, req.body);
    const accountId = await accountIdOf(sql, req.user);
    // Learner records whose name the person corrected: their organisations hear of it (Art. 19, ADR 0293).
    const corrected: NoticeMember[] = [];
    // The names asked for; each membership takes them as far as its HR system leaves them to the person.
    const requested = {
      ...(body.name !== undefined ? splitName(body.name) : {}),
      ...(body.firstName !== undefined ? { firstName: body.firstName } : {}),
      ...(body.lastName !== undefined ? { lastName: body.lastName } : {}),
    };
    // Update account and memberships together; take the same locks as HR settings/runs.
    await sql.begin(async (tx) => {
      const who = accountId ? tx`account_id=${accountId}` : tx`id=${req.user.sub}`;
      await tx`select id from tenants where id in (select tenant_id from users where ${who}) order by id for update`;
      const members = await tx<UserRow[]>`select * from users where ${who} and erased_at is null order by tenant_id`;
      for (const member of members) {
        const names = await filterIdentity(tx, member.id, member, { ...requested }, "manual");
        const firstName = names.firstName ?? member.firstName,
          lastName = names.lastName ?? member.lastName;
        await tx`update users set first_name=${firstName},last_name=${lastName},name=${[firstName, lastName].join(" ").trim()},
          locale=coalesce(${body.locale ?? null},locale) where id=${member.id}`;
        if (member.external && (firstName !== member.firstName || lastName !== member.lastName))
          corrected.push({ tenantId: member.tenantId, userId: member.id, external: true });
      }
      if (accountId) {
        const [a] = await tx<{ name: string }[]>`select name from accounts where id=${accountId}`;
        const base = members.find((u) => u.id === req.user.sub) ?? members[0] ?? splitName(a!.name);
        const names = { firstName: base.firstName, lastName: base.lastName, ...requested };
        await tx`update accounts set name=${[names.firstName, names.lastName].join(" ").trim()},locale=coalesce(${body.locale ?? null},locale) where id=${accountId}`;
      }
      // The zone the person chose, or null for automatic (ADR 0535): the account's, so each own account has its own.
      await setPersonZone(tx, accountId, body.timeZone);
    });
    if (corrected.length) {
      const [a] = await sql<{ name: string }[]>`select name from accounts where id = ${accountId}`;
      await notifyRecipients(
        { sql, mailer, config, log: req.log },
        { accountId, name: a?.name ?? req.user.name, change: "rectified", members: corrected, fields: ["name"] },
      );
    }
    const profileGiven = body.level !== undefined || body.interests !== undefined || body.background !== undefined;
    // A free learner's profile goes with their companion, the platform's (ADR 0352); a member's stays the membership's.
    const holder = profileGiven ? await profileHolder(sql, academy, req.user, true) : null;
    if (holder) {
      await withTenant(
        sql,
        { tenantId: holder.tenantId },
        (tx) => tx`
        insert into learner_profiles (user_id, tenant_id, level, interests, background)
        values (${holder.userId}, ${holder.tenantId}, ${body.level ?? null}, ${body.interests ?? ""}, ${body.background ?? ""})
        on conflict (user_id) do update set
          level = case when ${body.level !== undefined} then excluded.level else learner_profiles.level end,
          interests = case when ${body.interests !== undefined} then excluded.interests else learner_profiles.interests end,
          background = case when ${body.background !== undefined} then excluded.background else learner_profiles.background end,
          updated_at = now()
      `,
      );
    }
    if (!req.user.tid) return accountOnly(accountId!);
    return account(req.user.sub, req.user.tid);
  });
}

export function putMePasswordRoute(c: AuthContext) {
  const { app, sql, redis, issue, issueAccount, mine } = c;
  app.put("/v1/me/password", mine, async (req) => {
    const body = parseBody(ChangePasswordRequest, req.body);
    const me = req.user.tid ? await loadUser(sql, req.user.sub) : null;
    const accountId = await accountIdOf(sql, req.user);
    const acc = accountId ? await loadAccount(sql, accountId) : null;
    if (req.user.tid && !me) throw new HttpError(401, "unauthenticated", "user no longer exists");
    if (!acc) throw new HttpError(409, "no_account", "sign-in settings are managed by your learning platform");
    await limit(redis, `password-change:${acc.id}`, 10, 15 * 60);
    if (acc.passwordHash && !(await verifyPassword(body.current ?? "", acc.passwordHash))) {
      throw new HttpError(400, "wrong_password", "your current password is not right");
    }
    const problem = passwordProblem(body.password, acc.email);
    if (problem) throw new HttpError(400, problem, "choose a less guessable password");
    const hash = await hashPassword(body.password);
    await sql`update accounts set password_hash = ${hash}, password_changed_at = now(), password_change_required = false where id = ${acc.id}`;
    await recordForSession(sql, req.user, "user.password_changed");
    // Other devices sign in again with the new password, in every organisation; this one keeps going.
    // Tokens and connected agents end too: someone who knew the old password may have made them.
    await revokeAccount(redis, acc.id, now());
    await revokeEveryToken(sql, acc.id);
    return me ? issue(me, { sso: req.user.sso === me.tenantId }) : issueAccount(acc);
  });
}

export function deleteMeConnectionsRoute(c: AuthContext) {
  const { app, sql, mine } = c;
  app.delete("/v1/me/connections/:provider", mine, async (req, reply) => {
    const provider = OAuthProvider.parse((req.params as { provider: string }).provider);
    const accountId = await accountIdOf(sql, req.user);
    if (accountId) await sql`delete from user_identities where account_id = ${accountId} and provider = ${provider}`;
    await recordForSession(sql, req.user, "user.account_disconnected", { provider });
    return reply.status(204).send();
  });
}

/** Signs out every device, in every organisation, including this one. */
export function postMeSignOutEverywhereRoute(c: AuthContext) {
  const { app, sql, redis, mine } = c;
  app.post("/v1/me/sign-out-everywhere", mine, async (req, reply) => {
    const accountId = await accountIdOf(sql, req.user);
    if (accountId) await revokeAccount(redis, accountId);
    await revokeTokens(redis, req.user.sub);
    // Access tokens (MCP clients, scripts) are signed-in devices too.
    const all = accountId
      ? await memberships(sql, accountId)
      : req.user.tid
        ? [{ id: req.user.sub, tenantId: req.user.tid }]
        : [];
    for (const m of all) {
      await withTenant(sql, { tenantId: m.tenantId }, async (tx) => {
        await revokeAllTokens(tx, m.id);
        // The calendar feed's address too.
        await tx`delete from calendar_feeds where user_id = ${m.id}`;
      });
    }
    if (accountId) await revokeAccountTokens(sql, accountId);
    return reply.status(204).send();
  });
}
