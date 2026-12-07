/** The minute's sweep: escalating notices past the organisation's deadline and retrying the mails that failed. */
import { platformAudit } from "../auth/platform.js";
import { sweepMascotLifts } from "../mascot/block-notices.js";
import type { NoticeDeps } from "./common.js";
import { deliverNotice, deliverStatement, mailOrganisationAdmins } from "./mails.js";

const MAIL_TRIES = 5;

/**
 * Once a minute: notices an organisation left open past its deadline go to the platform's team;
 * receipts, decisions, statements and the mails to an organisation's administrators that the mail
 * server refused are tried again (a few times).
 */
export async function sweepNotices(deps: NoticeDeps, organisationDays: number): Promise<{ escalated: number }> {
  const { sql } = deps;
  const escalated = await sql<{ id: string; tenantId: string | null }[]>`
    update content_notices set handler = 'platform', escalated_at = now()
    where status = 'open' and handler = 'organisation' and received_at < now() - make_interval(days => ${organisationDays})
    returning id, tenant_id`;
  for (const e of escalated) {
    await platformAudit(sql, {
      actorId: null,
      action: "platform.notice_escalated",
      target: `notice:${e.id}`,
      details: { tenantId: e.tenantId, days: organisationDays },
    });
  }
  for (const n of await sql<{ id: string }[]>`
    select id from content_notices where (receipt_sent_at is null or (status = 'decided' and reporter_told_at is null)) and mail_attempts < ${MAIL_TRIES}
    order by received_at limit 50`)
    await deliverNotice(deps, n.id);
  for (const n of await sql<{ id: string }[]>`
    select id from content_notices where admins_mailed_at is null and handler = 'organisation' and status = 'open' and admins_mail_attempts < ${MAIL_TRIES}
    order by received_at limit 50`)
    await mailOrganisationAdmins(deps, n.id);
  for (const s of await sql<{ id: string }[]>`
    select id from statements_of_reasons where sent_at is null and not undeliverable and send_attempts < ${MAIL_TRIES} order by created_at limit 50`)
    await deliverStatement(deps, s.id);
  // The platform lifted a block on an organisation's mascot (ADR 0375): its global administrators are told.
  await sweepMascotLifts(deps);
  return { escalated: escalated.length };
}
