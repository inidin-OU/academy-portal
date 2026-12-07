import type { Locale } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { accountZoneSql, userZoneSql, zoneOfReporter } from "../time/recipient.js";

/** Someone mailed about a notice or a statement of reasons, with the zone the mail names its days in (ADR 0535 Z6). */
export interface NoticeRecipient {
  email: string;
  name: string;
  locale: Locale | null;
  zone: string;
}

/**
 * A notice's reporter: their account as it is now (a portal reporter is mailed at its address), and the zone of the
 * mails: theirs, or for someone without an account, the zone of whoever handles the notice.
 */
export async function reporterOf(
  sql: Sql,
  accountId: string | null,
  tenantId: string | null,
): Promise<{ account: Omit<NoticeRecipient, "zone"> | undefined; zone: string }> {
  const [account] = accountId
    ? await sql<Omit<NoticeRecipient, "zone">[]>`select email, name, locale from accounts where id = ${accountId}`
    : [];
  return { account, zone: await zoneOfReporter(sql, accountId, tenantId) };
}

/**
 * Who a statement of reasons goes to: the account or the member it concerns, or for an organisation's content its
 * global administrators (`toOrganisation`).
 */
export async function statementRecipients(
  sql: Sql,
  s: { accountId: string | null; userId: string | null; tenantId: string | null },
  toOrganisation: boolean,
): Promise<NoticeRecipient[]> {
  if (s.accountId)
    return sql<NoticeRecipient[]>`
      select email, name, locale, ${accountZoneSql(sql, "accounts.id")} as zone from accounts where id = ${s.accountId}`;
  if (s.userId)
    return sql<NoticeRecipient[]>`
      select email, name, locale, ${userZoneSql(sql, "users.id")} as zone from users where id = ${s.userId} and erased_at is null`;
  if (s.tenantId && toOrganisation)
    return sql<NoticeRecipient[]>`
      select email, name, locale, ${userZoneSql(sql, "users.id")} as zone from users
      where tenant_id = ${s.tenantId} and 'global_admin' = any(roles) and erased_at is null and suspended_at is null`;
  return [];
}
