import type { Locale } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import { addDays } from "../time/calendar.js";
import { effectivePlan } from "./plans.js";

/**
 * The end of beta plans, mailed (ADR 0408): when the platform's team sets or moves the end of an
 * organisation's beta plan, the people who run its finances hear the date and that they may choose
 * a plan of their own now, a smaller one too; a week before the end they hear it once more. An
 * organisation that booked a plan of its own already hears nothing more. Each mail is marked with
 * the end it was about before it goes out, so two sweeps never send it twice.
 */
const REMIND_DAYS = 7;
const PLAN_NAMES: Record<string, string> = {
  free: "Free",
  pro: "Team",
  business: "Business",
  enterprise: "Enterprise",
};

export async function sweepBetaPlanEnds(
  deps: { sql: Sql; mailer: Mailer; webUrl: string },
  log: { error(obj: unknown, msg: string): void },
  now = new Date(),
): Promise<number> {
  const { sql } = deps;
  // zone: customer – the organisation's own day (ADR 0535, R21): the plan holds until the end of its last day there,
  // and the reminder comes a week before that day.
  const due = await sql<
    { tenantId: string; name: string; plan: string; until: string; today: string; announce: boolean }[]
  >`
    select p.tenant_id, t.name, p.plan, p.until::text as until, l.today::text as today, p.end_announced_for is distinct from p.until as announce
    from organisation_plans p join tenants t on t.id = p.tenant_id
    cross join lateral (select (${now}::timestamptz at time zone t.time_zone)::date as today) l
    where p.beta and p.until is not null and p.until >= l.today
      and (p.end_announced_for is distinct from p.until or (p.until <= l.today + ${REMIND_DAYS}::int and p.end_reminded_for is distinct from p.until))`;
  let sent = 0;
  for (const d of due) {
    try {
      // Claimed first: one sweep mails it. An end within the week is announced once, not reminded too.
      const soon = d.until <= addDays(d.today, REMIND_DAYS);
      const [claimed] = d.announce
        ? await sql`update organisation_plans set end_announced_for = until, end_reminded_for = ${soon ? sql`until` : sql`end_reminded_for`}
            where tenant_id = ${d.tenantId} and beta and until = ${d.until}::date and end_announced_for is distinct from until returning 1`
        : await sql`update organisation_plans set end_reminded_for = until
            where tenant_id = ${d.tenantId} and beta and until = ${d.until}::date and end_reminded_for is distinct from until returning 1`;
      if (!claimed) continue;
      // Booked its own plan already: the beta plan no longer applies, nothing to tell.
      if (!(await effectivePlan(sql, d.tenantId)).beta) continue;
      const people = await sql<{ name: string; email: string; locale: Locale | null }[]>`
        select name, email, locale from users
        where tenant_id = ${d.tenantId} and erased_at is null and roles_can(roles, 'manageFinance') and email not like '%.invalid'`;
      const days = Math.max(
        0,
        Math.round((Date.parse(`${d.until}T00:00:00Z`) - Date.parse(`${d.today}T00:00:00Z`)) / 86400_000),
      );
      for (const p of people) {
        const when = new Intl.DateTimeFormat(p.locale ?? "en", { dateStyle: "long", timeZone: "UTC" }).format(
          new Date(`${d.until}T00:00:00Z`),
        );
        await deps.mailer
          .send(
            renderMail("beta_plan_ending", p.locale, p.email, {
              name: p.name,
              organisation: d.name,
              link: `${deps.webUrl}/admin/plan`,
              tenantId: d.tenantId,
              topic: PLAN_NAMES[d.plan] ?? d.plan,
              when,
              ...(d.announce ? {} : { count: days }),
            }),
          )
          .then(
            () => {
              sent++;
            },
            (err) => log.error({ err, tenantId: d.tenantId }, "beta plan end mail failed"),
          );
      }
    } catch (err) {
      log.error({ err, tenantId: d.tenantId }, "beta plan end sweep failed");
    }
  }
  return sent;
}
