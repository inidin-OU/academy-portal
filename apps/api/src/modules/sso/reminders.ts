import type { Locale } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { now } from "../../time/clock.js";

const REMIND_DAYS = 30;

/**
 * Tells an organisation's administrators when the client secret of their company sign-in runs out
 * within 30 days: once per secret (a new secret or expiry date clears the mark). Marking first
 * means several API instances send the mail once between them.
 */
export async function remindExpiringSecrets(sql: Sql, mailer: Mailer, webUrl: string): Promise<number> {
  const due = await sql<{ id: string; tenantId: string; name: string; secretExpiresAt: Date; organisation: string }[]>`
    update sso_connections c set expiry_reminded_at = now()
    from tenants t
    where t.id = c.tenant_id and c.secret_expires_at is not null and c.expiry_reminded_at is null
      -- zone: customer – the organisation's own today (ADR 0535, R5)
      and c.secret_expires_at <= (${now()}::timestamptz at time zone t.time_zone)::date + ${REMIND_DAYS}::int
    returning c.id, c.tenant_id, c.name, c.secret_expires_at, t.name as organisation
  `;
  for (const c of due) {
    const admins = await sql<{ name: string; email: string; locale: Locale | null }[]>`
      select name, email, locale from users
      where tenant_id = ${c.tenantId} and erased_at is null and roles_can(roles, 'manageOrg') and email not like '%.invalid'
    `;
    for (const a of admins) {
      const when = c.secretExpiresAt.toLocaleDateString(a.locale ?? "en", { dateStyle: "long", timeZone: "UTC" });
      await mailer.send(
        renderMail("sso_expiry", a.locale, a.email, {
          name: a.name,
          organisation: c.organisation,
          link: `${webUrl}/admin/sign-in`,
          topic: c.name,
          when,
        }),
      );
    }
  }
  return due.length;
}
