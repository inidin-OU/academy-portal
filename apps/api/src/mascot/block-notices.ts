import type { Locale } from "@academy/contracts";
import type { Config } from "../config.js";
import { audit } from "../compliance/audit.js";
import { withTenant, type Sql } from "../db/client.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import { blockLabel, type BlockPart } from "./blocks.js";

// ── A lift, told to the organisation ──

const MAIL_TRIES = 5;
const mascotLink = (config: Config) => `${config.webUrl}/admin/organisation#mascot`;

/**
 * Once a minute (with the notices' sweep): blocks the platform lifted are mailed to the
 * organisation's global administrators, with the note the platform gave, and recorded in the
 * organisation's audit log. A refused mail is tried again a few times, to those not told yet only:
 * each administrator told is noted at once, so a later try never mails them again.
 */
export async function sweepMascotLifts(deps: {
  sql: Sql;
  mailer: Mailer;
  config: Config;
  log?: { warn(obj: unknown, msg?: string): void };
}): Promise<number> {
  const { sql, mailer, config } = deps;
  const due = await sql<
    {
      id: string;
      tenantId: string;
      part: BlockPart;
      key: string;
      name: string;
      liftNote: string | null;
      organisation: string;
      told: string[];
    }[]
  >`
    select b.id, b.tenant_id, b.part, b.key, b.name, b.lift_note, t.name as organisation, b.lift_notified_to as told
    from tenant_mascot_blocks b join tenants t on t.id = b.tenant_id
    where b.lifted_at is not null and b.lift_notified_at is null and b.lift_mail_attempts < ${MAIL_TRIES}
    order by b.lifted_at limit 50`;
  let sent = 0;
  for (const b of due) {
    const admins = await sql<{ id: string; email: string; name: string; locale: Locale | null }[]>`
      select id, email, name, locale from users where tenant_id = ${b.tenantId} and 'global_admin' = any(roles) and erased_at is null and suspended_at is null`;
    try {
      for (const a of admins.filter((x) => x.email && !x.email.endsWith(".invalid") && !b.told.includes(x.id))) {
        await mailer.send(
          renderMail("mascot_block_lifted", a.locale, a.email, {
            tenantId: b.tenantId,
            name: a.name || a.email,
            organisation: b.organisation,
            link: mascotLink(config),
            topic: blockLabel(a.locale, b.name, b.part, b.key),
            ...(b.liftNote ? { details: b.liftNote } : {}),
          }),
        );
        await sql`update tenant_mascot_blocks set lift_notified_to = array_append(lift_notified_to, ${a.id}::uuid) where id = ${b.id}`;
      }
      await sql`update tenant_mascot_blocks set lift_notified_at = now() where id = ${b.id}`;
      await withTenant(sql, { tenantId: b.tenantId }, (tx) =>
        audit(tx, {
          tenantId: b.tenantId,
          actorId: null,
          action: "organisation.mascot_block_lift_notified",
          target: `mascot_block:${b.id}`,
          details: { part: b.part, ...(b.part === "set" ? {} : { key: b.key }), told: admins.length },
        }),
      );
      sent++;
    } catch (err) {
      deps.log?.warn({ err, block: b.id }, "mascot block lift mail failed");
      await sql`update tenant_mascot_blocks set lift_mail_attempts = lift_mail_attempts + 1 where id = ${b.id}`;
    }
  }
  return sent;
}
