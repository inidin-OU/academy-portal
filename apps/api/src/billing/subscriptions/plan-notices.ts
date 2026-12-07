/** Reliable administrator mail for a plan change withdrawn because an add-on still needs the old plan. */
import type { Locale, OrganisationAddonKey } from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { ADDON_NAMES } from "../addons.js";

/** Queue one notice per administrator as part of the transaction withdrawing the change. */
export async function queueBlockedPlan(
  tx: Tx,
  change: { tenantId: string; id: string; from: string; addon: OrganisationAddonKey },
) {
  await tx`insert into organisation_plan_change_notices (tenant_id, user_id, subscription_id, change_at, addon)
    select tenant_id, id, ${change.id}, ${change.from}, ${change.addon} from users where tenant_id = ${change.tenantId}
      and erased_at is null and roles_can(roles, 'manageOrg') and email not like '%.invalid'`;
}

/** A committed notice is removed only after delivery. Concurrent sweep workers claim different recipients. */
export async function sendBlockedPlanNotices(sql: Sql, mailer: Mailer, webUrl: string) {
  for (let i = 0; i < 30; i++) {
    const sent = await sql.begin(async (tx) => {
      const [n] = await tx<
        {
          id: string;
          tenantId: string;
          addon: OrganisationAddonKey;
          changeAt: Date;
          name: string;
          email: string;
          locale: Locale | null;
          organisation: string;
          timeZone: string;
          eligible: boolean;
        }[]
      >`select n.id, n.tenant_id, n.addon, n.change_at,
        u.name, u.email, u.locale, t.name as organisation, t.time_zone,
        (u.erased_at is null and roles_can(u.roles, 'manageOrg') and u.email not like '%.invalid') as eligible
        from organisation_plan_change_notices n join users u on u.id = n.user_id and u.tenant_id = n.tenant_id
        join tenants t on t.id = n.tenant_id where n.retry_at <= now() order by n.retry_at, n.id limit 1 for update of n skip locked`;
      if (!n) return false;
      if (n.eligible) {
        try {
          await mailer.send(
            renderMail("plan_change_blocked", n.locale, n.email, {
              name: n.name,
              tenantId: n.tenantId,
              organisation: n.organisation,
              topic: ADDON_NAMES[n.addon],
              when: new Intl.DateTimeFormat(n.locale ?? "en", { dateStyle: "long", timeZone: n.timeZone }).format(
                n.changeAt,
              ),
              link: `${webUrl}/admin/plan`,
            }),
          );
        } catch {
          await tx`update organisation_plan_change_notices set retry_at = now() + interval '10 minutes' where id = ${n.id}`;
          return true;
        }
      }
      await tx`delete from organisation_plan_change_notices where id = ${n.id}`;
      return true;
    });
    if (!sent) return;
  }
}
