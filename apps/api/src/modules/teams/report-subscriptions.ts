import { TrainingReportRequest, type ReportSubscription, type TrainingReportSettings } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import type { Mailer } from "../../mail/mailer.js";
import { reportActor, trainingReport } from "./reports.js";
import { reportMail } from "./report-format.js";
import { addDays, addMonths, localTimeOn, periodOf, type Day } from "../../time/calendar.js";
import { now as clockNow } from "../../time/clock.js";
import { zonesOfUsers } from "../../time/person-zone.js";
import { platformTimeZone } from "../../time/platform-zone.js";

export interface SubscriptionRow {
  id: string;
  tenantId: string;
  userId: string;
  name: string;
  report: TrainingReportSettings;
  cadence: "weekly" | "monthly";
  enabled: boolean;
  version: number;
  nextRunAt: Date;
  lastSentAt: Date | null;
  lastError: ReportSubscription["lastError"];
}
export const subscriptionView = (s: SubscriptionRow): ReportSubscription => ({
  id: s.id,
  name: s.name,
  report: s.report,
  cadence: s.cadence,
  enabled: s.enabled,
  nextRunAt: s.nextRunAt.toISOString(),
  lastSentAt: s.lastSentAt?.toISOString() ?? null,
  lastError: s.lastError,
});

const KIND = { weekly: "week", monthly: "month" } as const;
const HOUR = 3_600_000;

/**
 * Reports go out on Mondays or on the first of the month, at 08:00 for each recipient in their own zone (ADR 0535,
 * R16). The day of a run is a calendar date shared by its recipients; its first slot is the earliest 08:00 among them.
 * The day a scheduled run is for: the latest report day whose first slot is not after the scheduled instant. 08:00 on
 * a day falls between 18:00Z the day before (UTC+14) and 20:00Z on it (UTC−12), so 26 hours after a first slot it is
 * still that day's week or month in UTC, the start of the search. A run due at another instant (from before, or set
 * by hand) takes the report day before it, whose slots have come.
 */
export function reportDay(cadence: "weekly" | "monthly", scheduled: Date, zones: string[]): Day {
  const all = zones.length ? zones : [platformTimeZone()];
  const first = (day: Day) => Math.min(...all.map((z) => reportSlot(day, z).getTime()));
  // zone: utc – a calendar date the recipients share (see above), not a boundary of anyone's day
  let day = periodOf(KIND[cadence], "UTC", new Date(scheduled.getTime() + 26 * HOUR)).key;
  while (first(day) > scheduled.getTime()) day = cadence === "weekly" ? addDays(day, -7) : addMonths(day, -1);
  return day;
}

/** A recipient's run of a report day: 08:00 on it in their zone. */
export const reportSlot = (day: Day, zone: string): Date => localTimeOn(zone, day, 8);

/** The next run strictly after now: the first report day whose earliest slot among `zones` is after now, and that slot. */
export function nextReportRun(cadence: "weekly" | "monthly", now: Date, zones: string[]): Date {
  const all = zones.length ? zones : [platformTimeZone()];
  // zone: utc – a calendar date two days before now to start from; the slots name their zones
  let day = periodOf(KIND[cadence], "UTC", new Date(now.getTime() - 48 * HOUR)).key;
  for (;;) {
    const first = Math.min(...all.map((z) => reportSlot(day, z).getTime()));
    if (first > now.getTime()) return new Date(first);
    day = cadence === "weekly" ? addDays(day, 7) : addMonths(day, 1);
  }
}

/** The next run for people by their user ids: the earliest 08:00 among their own zones (ADR 0535, R16). */
export async function nextRunFor(sql: Sql, cadence: "weekly" | "monthly", userIds: string[], at: Date = clockNow()) {
  return nextReportRun(cadence, at, [...(await zonesOfUsers(sql, userIds)).values()]);
}

/** No persisted CSV or recipient list: each leased delivery re-reads its owner and current scope. */
export async function sendTrainingReports(
  sql: Sql,
  mailer: Mailer,
  webUrl: string,
  now = new Date(),
  paused: (tenantId: string, userId: string) => Promise<boolean> = async () => false,
): Promise<number> {
  const due = await sql<{ id: string; tenantId: string; userId: string }[]>`select id, tenant_id, user_id
    from training_report_subscriptions where enabled and next_run_at <= ${now} order by next_run_at, id limit 200`;
  let sent = 0;
  for (const candidate of due) {
    const context = { tenantId: candidate.tenantId, userId: candidate.userId };
    const leaseNow = new Date();
    const claimed = await withTenant(sql, context, async (tx) => {
      const [s] = await tx<SubscriptionRow[]>`select * from training_report_subscriptions where id = ${candidate.id}
        and enabled and next_run_at <= ${now} for update`;
      if (!s) return null;
      // Keep PostgreSQL's full timestamp precision in the period key; JS Date truncates microseconds.
      const [claim] = await tx<
        { claimId: string }[]
      >`insert into training_report_deliveries (tenant_id, subscription_id, scheduled_for, claimed_until)
        select tenant_id, id, next_run_at, ${new Date(leaseNow.getTime() + 600_000)}
        from training_report_subscriptions where id = ${s.id}
        on conflict (subscription_id, scheduled_for) do update set claim_id = gen_random_uuid(), claimed_until = excluded.claimed_until,
          attempts = training_report_deliveries.attempts + 1
        where training_report_deliveries.sent_at is null and training_report_deliveries.claimed_until < ${leaseNow} returning claim_id`;
      return claim ? { subscription: s, claimId: claim.claimId } : null;
    });
    if (!claimed) continue;
    const { subscription: s, claimId } = claimed;
    try {
      const mail = await withTenant(sql, context, async (tx) => {
        const [current] =
          await tx`select 1 from training_report_subscriptions s join training_report_deliveries d on d.subscription_id = s.id
          where s.id = ${s.id} and s.enabled and s.version = ${s.version} and d.claim_id = ${claimId} and d.sent_at is null`;
        if (!current) return null; // Paused, edited, removed, or reclaimed since the claim.
        const actor = await reportActor(tx, s.userId, { paused: await paused(s.tenantId, s.userId) });
        const report = await trainingReport(tx, actor, TrainingReportRequest.parse(s.report), now);
        return reportMail(report, actor.email, actor.locale, s.name, webUrl);
      });
      if (!mail) continue;
      const sendNow = new Date();
      const stillOwned = await withTenant(
        sql,
        context,
        (tx) => tx`update training_report_deliveries d
        set claimed_until = ${new Date(sendNow.getTime() + 600_000)} from training_report_subscriptions s
        where d.subscription_id = s.id and s.id = ${s.id} and s.enabled and s.version = ${s.version}
          and d.claim_id = ${claimId} and d.sent_at is null and d.claimed_until > ${sendNow} returning d.claim_id`,
      );
      if (!stillOwned.length) continue;
      await mailer.send(mail);
      const next = nextReportRun(s.cadence, now, [...(await zonesOfUsers(sql, [s.userId])).values()]);
      await withTenant(sql, context, async (tx) => {
        // Claiming locks the subscription before its delivery. Keep that order
        // here too: a concurrent claim must not deadlock an acknowledgement
        // after the email has already been sent, leaving it eligible for retry.
        await tx`select id from training_report_subscriptions where id = ${s.id} for update`;
        const [acknowledged] = await tx`update training_report_deliveries set sent_at = ${now}
          where subscription_id = ${s.id} and claim_id = ${claimId} and sent_at is null returning subscription_id`;
        if (acknowledged)
          await tx`update training_report_subscriptions set last_sent_at = ${now}, last_error = null,
          next_run_at = ${next} where id = ${s.id} and version = ${s.version}`;
      });
      sent++;
    } catch (err) {
      const revoked = err instanceof HttpError && err.statusCode === 403;
      await withTenant(sql, context, async (tx) => {
        await tx`select id from training_report_subscriptions where id = ${s.id} for update`;
        await tx`update training_report_deliveries set claimed_until = '-infinity'
          where subscription_id = ${s.id} and claim_id = ${claimId} and sent_at is null`;
        await tx`update training_report_subscriptions set last_error = ${revoked ? "access_revoked" : "delivery_failed"},
          enabled = case when ${revoked} then false else enabled end where id = ${s.id} and version = ${s.version}`;
      });
      // Leave the due date unchanged for transient failures. Other recipients still get their reports.
    }
  }
  return sent;
}
