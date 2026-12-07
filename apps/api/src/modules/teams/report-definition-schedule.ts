/** The schedule of saved reports: when each runs next and the sweep that mails them to their recipients. */
import { ReportSpec } from "@academy/contracts";
import { withTenant, type Sql, type TenantContext } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import type { Mailer } from "../../mail/mailer.js";
import { definitionMail, runReport } from "./report-definitions.js";
import { nextReportRun, nextRunFor, reportDay, reportSlot } from "./report-subscriptions.js";
import { reportActor } from "./reports.js";
import { zonesOfUsers } from "../../time/person-zone.js";
import { platformTimeZone } from "../../time/platform-zone.js";

/** The next run: the earliest 08:00 among the recipients' own zones (ADR 0535, R16), or none. */
export const nextDefinitionRun = (cadence: "none" | "weekly" | "monthly", now: Date, zones: string[]) =>
  cadence === "none" ? null : nextReportRun(cadence, now, zones);

/** The same for recipients by their user ids. */
export const nextDefinitionRunFor = async (sql: Sql, cadence: "none" | "weekly" | "monthly", recipientIds: string[]) =>
  cadence === "none" ? null : nextRunFor(sql, cadence, recipientIds);

/**
 * Scheduled saved reports (ADR 0052). A period is claimed with a lease; each recipient gets the report
 * as they may see it, and a retried period skips those already sent to. Each recipient gets it at 08:00 in their own
 * zone (ADR 0535, R16): the run starts with the earliest of them and stays open, sweep after sweep, until the last
 * recipient's 08:00 has come. The owner losing reporting
 * access pauses the schedule; a recipient without access is skipped.
 */
export async function sendReportDefinitions(
  sql: Sql,
  mailer: Mailer,
  webUrl: string,
  now = new Date(),
  paused: (tenantId: string, userId: string) => Promise<boolean> = async () => false,
): Promise<number> {
  const due = await sql<{ id: string; tenantId: string; ownerId: string }[]>`select id, tenant_id, owner_id
    from report_definitions where next_run_at <= ${now} order by next_run_at, id limit 200`;
  let sent = 0;
  for (const candidate of due) {
    const system = { tenantId: candidate.tenantId, userId: candidate.ownerId, system: true };
    const claimed = await claimDefinition(sql, system, candidate.id, now);
    if (!claimed) continue;
    const { definition: d, claimId } = claimed;
    const spec = ReportSpec.parse(d.spec);
    const zones = await zonesOfUsers(sql, d.recipientIds);
    const day = reportDay(d.cadence, d.nextRunAt, [...zones.values()]);
    let pending = false;
    let skipped = false;
    let failed = false;
    let revoked = false;
    try {
      // The owner must still be allowed to report; otherwise the schedule pauses.
      await withTenant(sql, { tenantId: candidate.tenantId, userId: d.ownerId }, async (tx) =>
        reportActor(tx, d.ownerId, { paused: await paused(candidate.tenantId, d.ownerId) }),
      );
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 403) revoked = true;
      else failed = true;
    }
    if (revoked) {
      await withTenant(sql, system, async (tx) => {
        await tx`select id from report_definitions where id = ${d.id} for update`;
        await tx`update report_definition_deliveries set claimed_until = '-infinity' where definition_id = ${d.id} and claim_id = ${claimId} and sent_at is null`;
        await tx`update report_definitions set cadence = 'none', next_run_at = null, last_error = 'access_revoked' where id = ${d.id} and version = ${d.version}`;
      });
      continue;
    }
    for (const recipient of failed ? [] : d.recipientIds.filter((id) => !claimed.sentTo.includes(id))) {
      // Not yet 08:00 for this recipient: a later sweep sends it.
      if (reportSlot(day, zones.get(recipient) ?? platformTimeZone()) > now) {
        pending = true;
        continue;
      }
      let mail;
      try {
        mail = await withTenant(sql, { tenantId: candidate.tenantId, userId: recipient }, async (tx) => {
          const actor = await reportActor(tx, recipient, { paused: await paused(candidate.tenantId, recipient) });
          return definitionMail(await runReport(tx, actor, spec, now), actor.email, actor.locale, d.name, webUrl);
        });
      } catch (err) {
        if (err instanceof HttpError && err.statusCode === 403) {
          skipped = true;
          continue;
        }
        failed = true;
        break;
      }
      // Still ours, and the definition unchanged since the claim?
      const owned = await withTenant(
        sql,
        system,
        (tx) => tx`update report_definition_deliveries v set claimed_until = ${new Date(Date.now() + 600_000)}
        from report_definitions d where v.definition_id = d.id and d.id = ${d.id} and d.version = ${d.version}
          and v.claim_id = ${claimId} and v.sent_at is null returning v.claim_id`,
      );
      if (!owned.length) {
        failed = true;
        break;
      }
      try {
        await mailer.send(mail);
      } catch {
        failed = true;
        break;
      }
      await withTenant(
        sql,
        system,
        (tx) => tx`update report_definition_deliveries set sent_to = array_append(sent_to, ${recipient}::uuid)
        where definition_id = ${d.id} and claim_id = ${claimId}`,
      );
      sent++;
    }
    const next = nextDefinitionRun(d.cadence, now, [...zones.values()]);
    await closeRun(sql, system, { ...d, claimId, next }, { failed, pending, skipped }, now);
  }
  return sent;
}

/** A due definition as claimed for one run. */
interface ClaimedDefinition {
  id: string;
  ownerId: string;
  name: string;
  spec: unknown;
  cadence: "weekly" | "monthly";
  recipientIds: string[];
  version: number;
  nextRunAt: Date;
}

/** Claims a due definition's run with a ten-minute lease; null when it is no longer due or another sweep holds it. */
async function claimDefinition(sql: Sql, system: TenantContext, id: string, now: Date) {
  const leaseNow = new Date();
  return withTenant(sql, system, async (tx) => {
    const [d] = await tx<ClaimedDefinition[]>`
      select id, owner_id, name, spec, cadence, recipient_ids, version, next_run_at from report_definitions
      where id = ${id} and next_run_at <= ${now} for update`;
    if (!d) return null;
    const [claim] = await tx<
      { claimId: string; sentTo: string[] }[]
    >`insert into report_definition_deliveries (tenant_id, definition_id, scheduled_for, claimed_until)
      select tenant_id, id, next_run_at, ${new Date(leaseNow.getTime() + 600_000)} from report_definitions where id = ${d.id}
      on conflict (definition_id, scheduled_for) do update set claim_id = gen_random_uuid(), claimed_until = excluded.claimed_until,
        attempts = report_definition_deliveries.attempts + 1
      where report_definition_deliveries.sent_at is null and report_definition_deliveries.claimed_until < ${leaseNow}
      returning claim_id, sent_to`;
    return claim ? { definition: d, ...claim } : null;
  });
}

/**
 * Ends a sweep's part of a run. Failed: the next sweep retries the recipients not yet reached. Pending: a later sweep
 * sends to those whose 08:00 has come. Else the run is done and the next one is set.
 */
async function closeRun(
  sql: Sql,
  system: TenantContext,
  run: { id: string; version: number; claimId: string; next: Date | null },
  outcome: { failed: boolean; pending: boolean; skipped: boolean },
  now: Date,
): Promise<void> {
  await withTenant(sql, system, async (tx) => {
    await tx`select id from report_definitions where id = ${run.id} for update`;
    if (outcome.failed || outcome.pending) {
      await tx`update report_definition_deliveries set claimed_until = '-infinity' where definition_id = ${run.id} and claim_id = ${run.claimId} and sent_at is null`;
      if (outcome.failed)
        await tx`update report_definitions set last_error = 'delivery_failed' where id = ${run.id} and version = ${run.version}`;
      return;
    }
    const [done] = await tx`update report_definition_deliveries set sent_at = ${now}
      where definition_id = ${run.id} and claim_id = ${run.claimId} and sent_at is null returning definition_id`;
    if (done)
      await tx`update report_definitions set last_sent_at = ${now}, last_error = ${outcome.skipped ? "recipient_skipped" : null},
      next_run_at = ${run.next} where id = ${run.id} and version = ${run.version}`;
  });
}
