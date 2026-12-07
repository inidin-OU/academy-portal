import { z } from "zod";
import { isUniqueViolation, withTenant, type Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import type { Claims } from "../../auth/plugin.js";
import type { UserRow } from "../../auth/session.js";
import { loadSettings } from "../../auth/platform.js";
import { accountIdOf, companyOnly, companySignInRequired, loadAccount, mayEnter } from "../../auth/accounts.js";
import { audit } from "../../compliance/audit.js";
import { recordConsentAtBooking } from "../../compliance/consents.js";
import type { Commerce } from "./context.js";
import type { Org } from "./items.js";

// Someone with a platform account joins an organisation from its public pages, as a customer.

export const JoinRequest = z.object({
  contactConsent: z.boolean().optional(),
  contactConsentVersion: z.string().max(40).optional(),
  locale: z.string().max(10).optional(),
});
type Join = z.infer<typeof JoinRequest>;
type Account = NonNullable<Awaited<ReturnType<typeof loadAccount>>>;

/** What the learning app gets for joining: no session, the organisation to exchange its token for. */
export const joinedInApp = (o: { slug: string; name: string }) => ({
  joined: true as const,
  organisation: { slug: o.slug, name: o.name },
});

/** The signed-in person's own account, which joins. */
export async function joiningAccount(sql: Sql, user: Claims): Promise<Account> {
  const accountId = await accountIdOf(sql, user);
  const account = accountId ? await loadAccount(sql, accountId) : null;
  if (!account) throw new HttpError(409, "no_account", "sign in with your own account to join");
  return account;
}

/** The account's membership in the organisation, if it has one. */
export async function membershipOf(sql: Sql, tenantId: string, accountId: string) {
  const [existing] = await sql<
    UserRow[]
  >`select * from users where tenant_id = ${tenantId} and account_id = ${accountId} and erased_at is null`;
  return existing;
}

/** A membership the account has already is entered, unless an invitation or the company sign-in stands in the way. */
export async function assertMayEnter(c: Commerce, existing: UserRow, account: Account, sso: Claims["sso"]) {
  // An invitation nobody accepted yet opens with its link, unless the mailbox is proven.
  if (!existing.joinedAt && !account.emailVerifiedAt)
    throw new HttpError(409, "accept_invitation", "accept the invitation from your email first");
  if (
    !mayEnter(
      existing,
      await companyOnly(c.sql, account.email, (await loadSettings(c.sql, c.config.allowSignup)).orgSignIn),
      sso,
    )
  )
    throw companySignInRequired();
}

/** The account joins the organisation as a student, with its consent to the organisation's offers where given. */
export async function addMember(c: Commerce, o: Org, account: Account, body: Join): Promise<UserRow> {
  const { contactConsent, contactConsentVersion, locale } = body;
  try {
    return await withTenant(c.sql, { tenantId: o.id }, async (tx) => {
      const [u] = await tx<UserRow[]>`
          insert into users (tenant_id, email, name, roles, locale, external, account_id, joined_at, contact_consent_at)
          values (${o.id}, ${account.email}, ${account.name || account.email}, '{student}', ${account.locale}, true, ${account.id}, now(), ${contactConsent ? new Date() : null})
          returning *
        `;
      // With its record: which text, in which version and language (ADR 0293).
      if (contactConsent)
        await recordConsentAtBooking(tx, { tenantId: o.id, userId: u!.id }, "organisation_offers", {
          version: contactConsentVersion,
          locale: locale ?? account.locale ?? undefined,
        });
      await appendEvent(
        tx,
        o.id,
        "user.created",
        { userId: u!.id, email: account.email, roles: ["student"] },
        `users/${u!.id}`,
      );
      await audit(tx, { tenantId: o.id, actorId: u!.id, action: "user.joined", target: `user:${u!.id}` });
      return u!;
    });
  } catch (err) {
    // Someone with this email is already here without this account (an LMS-created person).
    if (isUniqueViolation(err))
      throw new HttpError(409, "account_exists", "this email is already used in this organisation");
    throw err;
  }
}
