/**
 * A person deletes their own account: the request with its confirmation mail, the link that takes it back, and the
 * hourly sweep that deletes the accounts whose 48 hours are over.
 */
import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { DeleteAccountRequest } from "@academy/contracts";
import { HttpError, parseBody } from "../../../errors.js";
import { REVOKE_FOREVER, revokeAccount } from "../../../auth/plugin.js";
import { accountIdOf, companyManaged, loadAccount, memberships, revokeEveryToken } from "../../../auth/accounts.js";
import { verifyPassword } from "../../../auth/passwords.js";
import { platformAudit } from "../../../auth/platform.js";
import { siteNameOf } from "../../../auth/invitations.js";
import { renderMail } from "../../../mail/templates.js";
import { noticeMembers, notifyRecipients } from "../../../compliance/recipients.js";
import { eraseAccount, eraseMembership } from "../../../compliance/erase.js";
import { moment } from "../../../premium/texts.js";
import { zoneOfPerson } from "../../../time/zones.js";
import type { ComplianceContext } from "./context.js";

/** Deleting one's account takes effect 48 hours after it was asked. */
export const DELETION_DELAY_MS = 48 * 60 * 60_000;
const CancelDeletionRequest = z.object({ token: z.string().min(20).max(200) });
const deletionTokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

/** The request to delete one's account and the link of its confirmation mail that takes it back. */
export function registerOwnDeletion(app: FastifyInstance, { sql, redis, twoStep, mailer, config }: ComplianceContext) {
  /**
   * A person deletes their own account: the account is deactivated at once (every
   * session, token and paired device ends; no sign-in) and deleted for good 48 hours later, unless the
   * link in the confirmation email takes the deletion back. Organisations' own accounts are theirs to
   * delete; the last administrator of the platform hands that on first.
   */
  app.delete("/v1/me/account", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    if (req.user.via) throw new HttpError(403, "forbidden", "access tokens can't delete accounts");
    const body = parseBody(DeleteAccountRequest, req.body);
    const accountId = await accountIdOf(sql, req.user);
    const account = accountId ? await loadAccount(sql, accountId) : null;
    if (!account) throw new HttpError(409, "no_account", "this sign-in is managed by your learning platform");
    if (companyManaged(account))
      throw new HttpError(
        403,
        "company_account",
        "your organisation manages this account; ask its administrators to delete it",
      );
    if (account.passwordHash) {
      if (!body.password || !(await verifyPassword(body.password, account.passwordHash)))
        throw new HttpError(400, "wrong_password", "your password is not right");
    } else if (Date.now() / 1000 - ((req.user as { iat?: number }).iat ?? 0) > 600) {
      throw new HttpError(409, "sign_in_again", "sign in again (in the last ten minutes) to delete your account");
    }
    await twoStep.confirm(account, body.code);

    const token = randomBytes(32).toString("base64url");
    const [asked] = await sql<{ at: Date }[]>`
      update accounts set deletion_requested_at = now(), deletion_token_hash = ${deletionTokenHash(token)} where id = ${account.id}
      returning deletion_requested_at as at`;
    const deletesAt = new Date(asked!.at.getTime() + DELETION_DELAY_MS);
    // Deactivated now: what is signed in signs out, apps and agents lose their tokens.
    await revokeEveryToken(sql, account.id);
    await revokeAccount(redis, account.id);
    await platformAudit(sql, {
      actorId: account.id,
      action: "account.deletion_requested",
      target: `account:${account.id}`,
      details: { deletesAt: deletesAt.toISOString() },
    });
    const locale = account.locale ?? null;
    await mailer
      .send(
        renderMail("account_deletion_scheduled", locale, account.email, {
          name: account.name || account.email,
          organisation: siteNameOf(config),
          link: `${config.webUrl}/auth/keep-account#token=${encodeURIComponent(token)}`,
          // In the person's zone, which they asked it in, with its name (ADR 0535, stage 2).
          when: moment(deletesAt, locale ?? "en", await zoneOfPerson(sql, account.id)),
        }),
      )
      .catch((err) => req.log.warn({ err }, "account deletion mail failed"));
    return reply.status(202).send({ deletesAt: deletesAt.toISOString() });
  });

  /** The link of the confirmation email: takes the deletion back within the 48 hours. */
  app.post("/v1/accounts/deletion/cancel", async (req) => {
    const { token } = parseBody(CancelDeletionRequest, req.body);
    const [kept] = await sql<{ id: string }[]>`
      update accounts set deletion_requested_at = null, deletion_token_hash = null
      where deletion_token_hash = ${deletionTokenHash(token)} and deletion_requested_at > now() - make_interval(secs => ${DELETION_DELAY_MS / 1000})
      returning id`;
    if (!kept) throw new HttpError(400, "invalid_link", "this link has expired or was already used");
    await platformAudit(sql, { actorId: kept.id, action: "account.deletion_cancelled", target: `account:${kept.id}` });
    return { ok: true };
  });
}

/** The hourly sweep that deletes the accounts whose 48 hours are over, handed to the app through `deletions`. */
export function registerDeletionSweep(
  app: FastifyInstance,
  { sql, redis, mailer, config, deletions, erase }: ComplianceContext,
) {
  /** Deletes the accounts whose 48 hours are over, for good; the hourly sweep and tests call it. */
  async function finishAccountDeletions(now = new Date()): Promise<number> {
    const due = await sql<{ id: string }[]>`
      select id from accounts where deletion_requested_at is not null and deletion_requested_at <= ${new Date(now.getTime() - DELETION_DELAY_MS)}
      order by deletion_requested_at limit 50`;
    let done = 0;
    for (const { id } of due) {
      try {
        if (await eraseOwnAccount(id)) done++;
      } catch (err) {
        app.log.error({ err, account: id }, "account deletion failed; it is tried again in an hour");
      }
    }
    return done;
  }
  if (deletions) deletions.finish = finishAccountDeletions;
  if (config.env !== "test") {
    const timer = setInterval(
      () => void finishAccountDeletions().catch((err) => app.log.error({ err }, "account deletion sweep failed")),
      60 * 60_000,
    );
    timer.unref();
    app.addHook("onClose", async () => clearInterval(timer));
  }

  /** What deleting one's account used to do at once: memberships, the account, its sign-ins, the email. */
  async function eraseOwnAccount(accountId: string): Promise<boolean> {
    const account = await loadAccount(sql, accountId);
    if (!account) return false;
    // A platform account: its learner records, in whatever organisations it learns.
    const all = await memberships(sql, account.id);
    // The organisations that got the person's data from the platform (learner records) hear of the
    // erasure (Art. 19 GDPR, ADR 0293); their automations get person.erased as before.
    const told = await noticeMembers(sql, account.id);
    for (const m of all) await eraseMembership(erase, m.tenantId, m.id, { id: m.id, self: true });
    await notifyRecipients(
      { sql, mailer, config, log: app.log },
      { accountId: null, name: "A deleted account", change: "erased", members: told },
    );
    await platformAudit(sql, {
      actorId: account.id,
      action: "account.deleted_self",
      target: `account:${account.id}`,
      details: { memberships: all.length },
    });
    // The account, with its personal courses, lab projects and tickets and their files (ADR 0316).
    await eraseAccount(erase, account.id);
    await revokeAccount(redis, account.id, REVOKE_FOREVER);
    const site = siteNameOf(config);
    await mailer
      .send(
        renderMail("account_deleted", account.locale, account.email, {
          name: account.name || account.email,
          organisation: site,
          link: config.webUrl,
        }),
      )
      .catch((err) => app.log.warn({ err }, "account deletion mail failed"));
    return true;
  }
}
