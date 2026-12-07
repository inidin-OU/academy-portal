import type { Locale } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import { createAccountToken, createAuthToken, type TokenPurpose } from "./tokens.js";

export interface MailDeps {
  sql: Sql;
  mailer: Mailer;
  config: Config;
}

const PAGES: Record<TokenPurpose, string> = {
  invite: "/auth/invite",
  magic: "/auth/magic",
  reset: "/auth/reset",
  welcome: "/auth/welcome",
};

/** The name people know the portal by: the display name of MAIL_FROM ("Example Academy <…>"). */
export const siteNameOf = (config: Pick<Config, "mail">) =>
  /^\s*"?([^"<]+?)"?\s*</.exec(config.mail.from)?.[1] ?? "Academy";

type MembershipPurpose = Exclude<TokenPurpose, "welcome">;

/** Creates a one-time link for a person (and invalidates their older ones of the same kind). */
export async function createLink(
  { sql, config }: Pick<MailDeps, "sql" | "config">,
  purpose: MembershipPurpose,
  input: { tenantId: string; userId: string },
): Promise<{
  link: string;
  user: { email: string; name: string; locale: Locale | null; organisation: string };
} | null> {
  const token = await withTenant(sql, { tenantId: input.tenantId }, (tx) =>
    createAuthToken(tx, config.cell.id, { tenantId: input.tenantId, userId: input.userId, purpose }),
  );
  const [user] = await sql<{ email: string; name: string; locale: Locale | null; organisation: string }[]>`
    select u.email, u.name, u.locale, t.name as organisation from users u join tenants t on t.id = u.tenant_id where u.id = ${input.userId}
  `;
  if (!user) return null;
  // The token travels in the fragment: it never reaches web server or proxy logs.
  return { link: `${config.webUrl}${PAGES[purpose]}#token=${encodeURIComponent(token)}`, user };
}

/**
 * Creates a one-time link for a person and emails it in their language.
 * Returns false when the mail server refused, so callers can offer a resend.
 */
export async function sendLink(
  deps: MailDeps,
  purpose: MembershipPurpose,
  input: { tenantId: string; userId: string; locale?: Locale | null; inviter?: string | null },
): Promise<boolean> {
  const created = await createLink(deps, purpose, input);
  if (!created) return false;
  const { link, user: u } = created;
  try {
    await deps.mailer.send(
      renderMail(purpose, u.locale ?? input.locale, u.email, {
        tenantId: input.tenantId,
        name: u.name,
        organisation: u.organisation,
        link,
        inviter: input.inviter ?? undefined,
      }),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Emails a one-time link for an account rather than a membership: signing in or choosing a new
 * password for someone with no organisation, or confirming a signup on the platform. Returns
 * false when the mail server refused.
 */
export async function sendAccountLink(
  deps: MailDeps,
  purpose: Exclude<TokenPurpose, "invite">,
  account: { id: string; email: string; name: string; locale: Locale | null },
  locale?: Locale | null,
): Promise<boolean> {
  const token = await createAccountToken(deps.sql, deps.config.cell.id, { accountId: account.id, purpose });
  const link = `${deps.config.webUrl}${PAGES[purpose]}#token=${encodeURIComponent(token)}`;
  const [scope] = await deps.sql<{ tenantId: string | null }[]>`select tenant_id from accounts where id=${account.id}`;
  try {
    await deps.mailer.send(
      renderMail(purpose, account.locale ?? locale, account.email, {
        tenantId: scope?.tenantId ?? undefined,
        name: account.name || account.email,
        organisation: siteNameOf(deps.config),
        link,
      }),
    );
    return true;
  } catch {
    return false;
  }
}
