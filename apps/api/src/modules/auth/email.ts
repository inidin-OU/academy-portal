/** Changing a platform account's sign-in address: the request, the link to confirm it, and what follows. */
import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { ChangeEmailRequest, TokenRequest, type EmailChangeInfo, type Locale } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import type { Config } from "../../config.js";
import type { CellDirectory } from "../../cells/directory.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { confirmPerson } from "../../auth/confirm.js";
import { limit } from "../../auth/ratelimit.js";
import { siteNameOf } from "../../auth/invitations.js";
import { accountSessionIssuer, loadUser, sessionIssuer, type UserRow } from "../../auth/session.js";
import { loadSettings, platformAudit, platformPolicy } from "../../auth/platform.js";
import {
  accountIdOf,
  companyOnly,
  loadAccount,
  memberships,
  revokeEveryToken,
  type AccountRow,
} from "../../auth/accounts.js";
import { revokeAccount, type Claims } from "../../auth/plugin.js";
import type { TwoStep } from "../../auth/mfa.js";
import type { Passkeys } from "../../auth/passkeys.js";
import { flushHrIdentities } from "../../hr/identity.js";
import { notifyRecipients, type NoticeMember } from "../../compliance/recipients.js";
import { operatorSettings } from "../../operator/operator.js";
import { platformStripe } from "../../premium/subscriptions.js";
import { offerStripe } from "../../payments/offers-stripe.js";
import { warnIgnored } from "../../logging/ignored.js";

/** The operator's settings that can't be read: the contact configured for the platform holds. */
const settingsUnread = warnIgnored(
  "operator.settings",
  "the operator's settings couldn't be read: the configured contact holds",
  null,
);

interface Deps {
  sql: Sql;
  redis: Redis;
  config: Config;
  directory: CellDirectory;
  identities: IdentityDirectory;
  mailer: Mailer;
  twoStep: TwoStep;
  passkeys: Passkeys;
}

/** How long the confirmation link works. */
export const EMAIL_CHANGE_HOURS = 24;
/** Requests per account and hour (each sends a mail to an address the person chose). */
const REQUESTS_PER_HOUR = 5;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const now = () => Math.floor(Date.now() / 1000);
const badLink = () =>
  new HttpError(
    400,
    "invalid_link",
    "this link has expired or was already used, or it belongs to another account; sign in with the account that asked for the change",
  );

/** "j…@example.com": enough for the person to recognise it, without handing the full address to whoever reads the old mailbox. */
export const maskEmail = (email: string) => {
  const at = email.lastIndexOf("@");
  return at > 0 ? `${email[0]}…${email.slice(at)}` : "…";
};

/**
 * Whether the person learns at an organisation that lets people with this address in only through
 * its company sign-in ("Company sign-in only" on a proven domain). Moving the address out of that
 * domain would take their learner record there out of the company sign-in, so the address stays.
 */
async function lockedByCompany(sql: Sql, account: AccountRow, orgSignIn: boolean): Promise<boolean> {
  const locked = await companyOnly(sql, account.email, orgSignIn);
  if (!locked.size) return false;
  return (await memberships(sql, account.id)).some((m) => locked.has(m.tenantId));
}

/** An organisation's account whose address no company sign-in, directory, SCIM or HR source keeps. */
async function localMember(sql: Sql, account: AccountRow): Promise<boolean> {
  const [row] = await sql`
    select 1 from users u where u.account_id = ${account.id} and u.erased_at is null and u.scim_id is null
      and not exists (select 1 from user_identities i where i.account_id = ${account.id} and i.provider = 'sso')
      and not exists (select 1 from hr_connections c where c.tenant_id = u.tenant_id and c.enabled and c.confirmed_at is not null and 'email' = any(c.identity_owned_fields))`;
  return !!row;
}

/** What My account shows about changing the address (see EmailChangeInfo). */
export async function emailChangeInfo(
  sql: Sql,
  account: AccountRow | null,
  orgSignIn: boolean,
): Promise<EmailChangeInfo> {
  if (!account) return { allowed: false, reason: "no_account", pending: null };
  // An organisation's own account (ADR 0023) whose address its company sign-in, directory or HR system
  // keeps stays theirs. A local member changes it themselves, as everyone else:
  // once they signed in, their administrators no longer can, so nobody can send themselves their links.
  if (account.tenantId && !(await localMember(sql, account)))
    return { allowed: false, reason: "organisation_managed", pending: null };
  if (await lockedByCompany(sql, account, orgSignIn))
    return { allowed: false, reason: "company_sign_in", pending: null };
  const [p] = await sql<{ newEmail: string; expiresAt: Date }[]>`
    select new_email, expires_at from account_email_changes
    where account_id = ${account.id} and confirmed_at is null and cancelled_at is null and expires_at > now()
  `;
  return {
    allowed: true,
    reason: null,
    pending: p ? { email: p.newEmail, expiresAt: p.expiresAt.toISOString() } : null,
  };
}

/**
 * A platform account changes its own email address (ADR 0304, GDPR Art. 16).
 *
 * - Signed in, by the person: access tokens can't. Confirmed again with the password (and the
 *   authenticator code where two-step sign-in is on) or with one of the account's passkeys; an
 *   account without either signed in in the last ten minutes, as for deleting it.
 * - The new address gets a link; only when it is opened, signed in to the same account, does the
 *   address change. The link is useless to anyone else: it needs that account's session, and it works
 *   only for that one pending change, once, for 24 hours.
 * - The answer doesn't say whether another account has the address: such an address gets a notice
 *   instead of a link, and nothing changes. The check runs again on confirming.
 * - On confirming: the account and each of its learner records take the address, the global sign-in
 *   directory follows, every other session and access token ends, the old address gets a notice with
 *   whom to write to if it wasn't the person (no link that undoes anything without signing in), the
 *   organisations that received the address with a learner record hear of the correction (Art. 19),
 *   and Stripe's customer of a Pro subscription gets the new address for its receipts.
 * - Organisations' own accounts are refused: their organisation changes them (Manage → People, the
 *   company sign-in, the directory or the HR system). So is an address that an organisation the
 *   person learns at signs in through its company sign-in only.
 */
export async function emailChangeRoutes(app: FastifyInstance, deps: Deps) {
  const ctx = emailChangeContext(app, deps);
  registerEmailRequest(app, ctx);
  registerEmailCancel(app, ctx);
  registerEmailConfirm(app, ctx);
}

/** The session issuers and checks every email change route uses, built once per registration. */
function emailChangeContext(
  app: FastifyInstance,
  { sql, redis, config, directory, identities, mailer, twoStep, passkeys }: Deps,
) {
  const mine = { preHandler: [app.authenticateAccount] };
  const issue = sessionIssuer(app, sql, directory.self.id, platformPolicy(sql, config.allowSignup));
  const issueAccount = accountSessionIssuer(app, sql, directory.self.id);
  const site = siteNameOf(config);
  const orgSignIn = async () => (await loadSettings(sql, config.allowSignup)).orgSignIn;

  /** The session's own platform account, or the reason it can't change its address here. */
  async function own(user: Claims): Promise<AccountRow> {
    if (user.via || user.ro) throw new HttpError(403, "forbidden", "access tokens can't change the sign-in address");
    const id = await accountIdOf(sql, user);
    const account = id ? await loadAccount(sql, id) : null;
    const info = await emailChangeInfo(sql, account, await orgSignIn());
    if (!info.allowed) {
      if (info.reason === "no_account")
        throw new HttpError(409, "no_account", "this sign-in is managed by your learning platform");
      if (info.reason === "company_sign_in")
        throw new HttpError(
          403,
          "company_sign_in_address",
          "an organisation you learn at signs you in with this address through its company sign-in; it can't be changed here",
        );
      throw new HttpError(
        403,
        "organisation_managed",
        "your organisation manages this account's email address; ask its administrators",
      );
    }
    return account!;
  }

  /** The address another account here or another region already has, or a person in one of the account's organisations. */
  async function taken(account: AccountRow, email: string): Promise<boolean> {
    // An organisation's account: unique among that organisation's accounts; a platform account: among platform accounts.
    const [platform] =
      await sql`select 1 from accounts where email = ${email} and tenant_id is not distinct from ${account.tenantId} and id <> ${account.id}`;
    if (platform) return true;
    const [member] = await sql`
      select 1 from users u where u.email = ${email} and u.account_id is distinct from ${account.id}
        and u.tenant_id in (select tenant_id from users where account_id = ${account.id} and erased_at is null)
    `;
    if (member) return true;
    return (await identities.find(email)).some((e) => !directory.isLocal(e.cellId));
  }

  /** Signed in again (see ChangeEmailRequest); throws when not. */
  async function reauthenticate(account: AccountRow, body: ChangeEmailRequest, iat: number | undefined): Promise<void> {
    await confirmPerson({ redis, twoStep, passkeys }, account, body, iat, "change your email address");
  }

  /** Receipts and invoices of a Pro subscription go to the new address (best effort; Stripe keeps the old one otherwise). */
  async function updateStripeCustomers(accountId: string, email: string) {
    const cfg = platformStripe(config);
    if (!cfg) return;
    const rows = await sql<
      { customerId: string }[]
    >`select distinct customer_id from premium_subscriptions where account_id = ${accountId} and customer_id is not null`;
    for (const r of rows) await offerStripe(cfg, "POST", `customers/${encodeURIComponent(r.customerId)}`, { email });
  }

  const helpers = { mine, issue, issueAccount, site, own, taken, reauthenticate, updateStripeCustomers };
  return { sql, redis, config, directory, identities, mailer, twoStep, passkeys, ...helpers };
}

type EmailCtx = ReturnType<typeof emailChangeContext>;

/** Confirming with a passkey, and asking for the change. */
function registerEmailRequest(app: FastifyInstance, ctx: EmailCtx) {
  const { sql, redis, config, identities, mailer, passkeys, mine, site, own, taken, reauthenticate } = ctx;
  /** Options for confirming with one of the account's passkeys (the browser offers only those). */
  app.post("/v1/me/email/passkey-options", mine, async (req) => {
    const account = await own(req.user);
    await limit(redis, `email-change-passkey:${account.id}`, 20, 15 * 60);
    return passkeys.confirmOptions(account.id);
  });

  /** Asks for the change: the new address gets a link to confirm it. */
  app.post("/v1/me/email", mine, async (req, reply) => {
    const body = parseBody(ChangeEmailRequest, req.body);
    const account = await own(req.user);
    // The same normalisation as signing up (POST /v1/accounts).
    const email = body.email.toLowerCase();
    if (email === account.email) throw new HttpError(400, "same_email", "this is your address already");
    // LMS-created people have such addresses (migrations/0064): they never reach an account.
    if (email.endsWith(".invalid")) throw new HttpError(400, "invalid_email", "this address can't receive email");

    await reauthenticate(account, body, (req.user as { iat?: number }).iat);
    await limit(redis, `email-change:${account.id}`, REQUESTS_PER_HOUR, 60 * 60);
    await limit(redis, `email-change-to:${identities.hash(email)}`, REQUESTS_PER_HOUR, 60 * 60);
    const locale: Locale | null = account.locale ?? body.locale ?? null;
    // Done changes go after a week.
    await sql`delete from account_email_changes where (confirmed_at is not null or cancelled_at is not null or expires_at < now()) and created_at < now() - interval '7 days'`;
    // An address another account has gets a notice instead of the link, and the change waits like any
    // other until it runs out: neither the answer nor My account says which addresses have an account.
    const refused = await taken(account, email);
    const token = `${config.cell.id}.${randomBytes(32).toString("base64url")}`;
    const row = await sql.begin(async (tx) => {
      // One request at a time per account; an open change is replaced (its link stops working).
      await tx`select id from accounts where id = ${account.id} for update`;
      await tx`update account_email_changes set cancelled_at = now() where account_id = ${account.id} and confirmed_at is null and cancelled_at is null`;
      const [r] = await tx<{ expiresAt: Date }[]>`
        insert into account_email_changes (account_id, new_email, token_hash, expires_at)
        values (${account.id}, ${email}, ${hash(refused ? randomBytes(32).toString("base64url") : token)}, now() + make_interval(hours => ${EMAIL_CHANGE_HOURS}))
        returning expires_at
      `;
      return r!;
    });
    await platformAudit(sql, {
      actorId: account.id,
      action: refused ? "account.email_change_refused" : "account.email_change_requested",
      target: `account:${account.id}`,
      details: refused ? { reason: "taken" } : { to: email },
    });
    if (refused) {
      await mailer
        .send(
          renderMail("email_change_taken", locale, email, {
            name: email,
            organisation: site,
            link: `${config.webUrl}/login`,
          }),
        )
        .catch((err) => req.log.warn({ err }, "email change notice failed"));
    } else {
      // The token travels in the fragment: it never reaches web server or proxy logs.
      const link = `${config.webUrl}/auth/email-change#token=${encodeURIComponent(token)}`;
      try {
        await mailer.send(
          renderMail("email_change_confirm", locale, email, {
            name: account.name || email,
            organisation: site,
            link,
            topic: email,
          }),
        );
      } catch (err) {
        req.log.warn({ err }, "email change link failed");
        await sql`update account_email_changes set cancelled_at = now() where token_hash = ${hash(token)}`;
        throw new HttpError(502, "mail_failed", "the email could not be sent; try again later");
      }
    }
    return reply.status(202).send({ sent: true, expiresAt: row.expiresAt.toISOString() });
  });
}

/** Withdrawing the open change. */
function registerEmailCancel(app: FastifyInstance, ctx: EmailCtx) {
  const { sql, mine, own } = ctx;
  /** Withdraws the open change; its link stops working. */
  app.delete("/v1/me/email", mine, async (req, reply) => {
    const account = await own(req.user);
    const done =
      await sql`update account_email_changes set cancelled_at = now() where account_id = ${account.id} and confirmed_at is null and cancelled_at is null returning id`;
    if (done.length)
      await platformAudit(sql, {
        actorId: account.id,
        action: "account.email_change_cancelled",
        target: `account:${account.id}`,
      });
    return reply.status(204).send();
  });
}

/** Confirming the change from the link in the new mailbox. */
function registerEmailConfirm(app: FastifyInstance, ctx: EmailCtx) {
  const { sql, redis, config, identities, mailer, mine, issue, issueAccount, site, own, taken, updateStripeCustomers } =
    ctx;
  /** The link from the new address, opened signed in to the account that asked: the address changes. */
  app.post("/v1/me/email/confirm", mine, async (req) => {
    const { token } = parseBody(TokenRequest, req.body);
    const account = await own(req.user);
    await limit(redis, `email-confirm:${account.id}`, 10, 15 * 60);
    const [pending] = await sql<{ id: string; newEmail: string }[]>`
      select id, new_email from account_email_changes
      where token_hash = ${hash(token)} and account_id = ${account.id} and confirmed_at is null and cancelled_at is null and expires_at > now()
    `;
    if (!pending) throw badLink();
    const email = pending.newEmail;
    if (await taken(account, email)) {
      await sql`update account_email_changes set cancelled_at = now() where id = ${pending.id}`;
      throw new HttpError(409, "email_taken", "another account has this address now; nothing was changed");
    }
    const old = account.email;
    // Learner records whose address changes: their organisations received it with the booking.
    const told: NoticeMember[] = [];
    const tenants: string[] = [];
    try {
      await sql.begin(async (tx) => {
        // The same locks as HR settings and runs, and as a name change in My account.
        await tx`select id from tenants where id in (select tenant_id from users where account_id = ${account.id}) order by id for update`;
        const [used] = await tx`
          update account_email_changes set confirmed_at = now()
          where id = ${pending.id} and confirmed_at is null and cancelled_at is null and expires_at > now() returning id
        `;
        if (!used) throw badLink();
        // The link proved the new mailbox.
        await tx`update accounts set email = ${email}, email_verified_at = now() where id = ${account.id} and tenant_id is not distinct from ${account.tenantId}`;
        const members = await tx<
          UserRow[]
        >`select * from users where account_id = ${account.id} and erased_at is null order by tenant_id`;
        for (const m of members) {
          await tx`update users set email = ${email} where id = ${m.id}`;
          // The global sign-in directory follows (durably: hr/identity.ts retries what fails). No
          // revocation from there: this request ends the other sessions itself and keeps its own.
          await tx`insert into hr_identity_pending (tenant_id, user_id, account_id, revoke_before) values (${m.tenantId}, ${m.id}, ${account.id}, 0)
            on conflict (user_id) do update set account_id = excluded.account_id`;
          tenants.push(m.tenantId);
          if (m.external) told.push({ tenantId: m.tenantId, userId: m.id, external: true });
        }
        // Sign-in links sent to the old address stop working.
        await tx`update auth_tokens set used_at = now() where used_at is null and (account_id = ${account.id} or user_id in (select id from users where account_id = ${account.id}))`;
      });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "23505") {
        await sql`update account_email_changes set cancelled_at = now() where id = ${pending.id}`;
        throw new HttpError(409, "email_taken", "another account has this address now; nothing was changed");
      }
      // A membership from before learner records (ADR 0023) whose address an HR system keeps (migrations/0137).
      if (code === "AC003")
        throw new HttpError(
          403,
          "organisation_managed",
          "an organisation's HR system manages this address; ask its administrators",
        );
      throw err;
    }
    for (const tenantId of tenants) {
      await flushHrIdentities({ sql, redis, identities, config }, tenantId).catch((err) =>
        req.log.error({ err }, "sign-in directory update pending retry"),
      );
    }
    await platformAudit(sql, {
      actorId: account.id,
      action: "account.email_changed",
      target: `account:${account.id}`,
      details: { from: old, to: email },
    });
    // Every other device signs in again with the new address; tokens and connected agents end too.
    await revokeAccount(redis, account.id, now());
    await revokeEveryToken(sql, account.id);

    const fresh = (await loadAccount(sql, account.id))!;
    const locale = fresh.locale;
    // The old address hears of it, with whom to tell if it wasn't the person.
    const contact = config.contact.email ?? (await operatorSettings(sql).catch(settingsUnread))?.email ?? null;
    await mailer
      .send({
        ...renderMail("email_change_notice", locale, old, {
          name: fresh.name || old,
          organisation: site,
          topic: maskEmail(email),
          link: contact ? `mailto:${contact}` : `${config.webUrl}/login`,
          inviter: contact ?? undefined,
        }),
        ...(contact ? { replyTo: contact } : {}),
      })
      .catch((err) => req.log.warn({ err }, "old address notice failed"));
    if (told.length) {
      await notifyRecipients(
        { sql, mailer, config, log: req.log },
        { accountId: account.id, name: fresh.name || email, change: "rectified", members: told, fields: ["email"] },
      ).catch((err) => req.log.warn({ err }, "recipients notice failed"));
    }
    await updateStripeCustomers(account.id, email).catch((err) =>
      req.log.warn({ err }, "Stripe customer email update failed"),
    );

    // This session goes on, with the new address.
    if (req.user.tid) {
      const me = await loadUser(sql, req.user.sub);
      if (me) return issue(me, { sso: req.user.sso === me.tenantId });
    }
    return issueAccount(fresh);
  });
}
