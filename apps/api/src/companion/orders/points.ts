/** Course prices and Pro's course points: the monthly lot, the balance, spending and giving back (ADR 0227). */
import { CoursePricing } from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { premiumActive } from "../../auth/premium.js";
import { personPeriod, untilNotPassedSql } from "../../time/person.js";
import { zoneOfPerson } from "../../time/zones.js";

/** Points given back after their lot ran out stay this long. */
const REFUND_DAYS = 30;

/** The sizes' prices and points, Pro's points a month and its discount, as Admin console → Pricing keeps them. */
export async function coursePricing(sql: Sql | Tx): Promise<CoursePricing> {
  const [s] = await sql<{ coursePrices: unknown; coursePointsMonth: number; courseDiscountPercent: number }[]>`
    select course_prices, course_points_month, course_discount_percent from premium_settings`;
  return CoursePricing.parse({
    sizes: s!.coursePrices,
    pointsMonth: s!.coursePointsMonth,
    discountPercent: s!.courseDiscountPercent,
  });
}

/**
 * The billing month Pro's points are for (ADR 0227): from a subscription, the month of its period
 * that holds today (a yearly plan has twelve); none while it is a trial; Pro given by hand, the
 * person's month in their zone (ADR 0535, stage 2); a lot only once the last lapsed, so never a month twice.
 */
async function billingMonth(sql: Sql | Tx, accountId: string): Promise<{ end: Date; period: Date | string } | null> {
  const [manual] =
    await sql`select 1 from platform_plans where account_id = ${accountId} and ${untilNotPassedSql(sql, "until", "account_id")}`;
  const [sub] = await sql<{ status: string; start: Date | null; end: Date | null }[]>`
    select s.status, m.start, m.end from premium_subscriptions s
    left join lateral (
      select s.period_end - make_interval(months => k) as start, s.period_end - make_interval(months => k - 1) as end
      from generate_series(1, 13) k where s.period_end - make_interval(months => k) <= now() order by k limit 1
    ) m on true
    where s.account_id = ${accountId} and s.status in ('trialing', 'active', 'past_due') order by s.created_at desc limit 1`;
  if (!manual && sub?.status === "trialing") return null;
  if (!manual && sub?.start && sub.end) return { end: sub.end, period: sub.start };
  const month = personPeriod(await zoneOfPerson(sql, accountId), "month");
  return { end: month.next, period: month.key };
}

/**
 * Pro's points for this billing month, granted the first time they are looked at. They lapse at its
 * end and don't add up, so nothing is lost when Pro ends (ADR 0227).
 */
export async function grantMonth(sql: Sql | Tx, accountId: string): Promise<void> {
  if (!(await premiumActive(sql as Sql, accountId))) return;
  const month = await billingMonth(sql, accountId);
  const { pointsMonth } = await coursePricing(sql);
  if (!month || pointsMonth < 1) return;
  await sql`
    insert into course_point_lots (account_id, source, period, points_total, points_left, expires_at)
    select ${accountId}, 'pro_month', ${month.period}::date, ${pointsMonth}, ${pointsMonth}, ${month.end}
    where ${month.end}::timestamptz > now()
      and not exists (select 1 from course_point_lots where account_id = ${accountId} and source = 'pro_month' and expires_at > now())
    on conflict do nothing
  `;
}

/** The points a person has left in lots that haven't expired. */
export async function balanceOf(sql: Sql | Tx, accountId: string): Promise<number> {
  const [r] = await sql<
    { left: number }[]
  >`select coalesce(sum(points_left), 0)::int as left from course_point_lots where account_id = ${accountId} and expires_at > now()`;
  return r!.left;
}

/**
 * Takes points, the soonest to expire first; false when there aren't enough. `grantId`: the course
 * feature they pay for (ADR 0437), so it can be given back alone.
 */
export async function spendPoints(
  tx: Tx,
  accountId: string,
  points: number,
  orderId: string,
  grantId: string | null = null,
): Promise<boolean> {
  const lots = await tx<{ id: string; left: number }[]>`
    select id, points_left as left from course_point_lots where account_id = ${accountId} and expires_at > now() and points_left > 0
    order by expires_at, created_at for update
  `;
  if (lots.reduce((s, l) => s + l.left, 0) < points) return false;
  let due = points;
  for (const l of lots) {
    if (!due) break;
    const take = Math.min(due, l.left);
    await tx`update course_point_lots set points_left = points_left - ${take} where id = ${l.id}`;
    await tx`insert into course_point_spends (account_id, lot_id, points, order_id, grant_id) values (${accountId}, ${l.id}, ${take}, ${orderId}, ${grantId})`;
    due -= take;
  }
  return true;
}

/** Gives an order's points back: into their lot while it lasts, else into a lot of their own. */
export async function refundPoints(sql: Sql, orderId: string): Promise<void> {
  await sql.begin(async (tx) => {
    const spends = await tx<{ id: string; accountId: string; lotId: string; points: number; live: boolean }[]>`
      select s.id, s.account_id, s.lot_id, s.points, l.expires_at > now() + interval '1 day' as live
      from course_point_spends s join course_point_lots l on l.id = s.lot_id
      where s.order_id = ${orderId} and s.refunded_at is null for update of s
    `;
    for (const s of spends) {
      if (s.live) await tx`update course_point_lots set points_left = points_left + ${s.points} where id = ${s.lotId}`;
      else
        await tx`
          insert into course_point_lots (account_id, source, points_total, points_left, expires_at)
          values (${s.accountId}, 'refund', ${s.points}, ${s.points}, now() + make_interval(days => ${REFUND_DAYS}))
        `;
      await tx`update course_point_spends set refunded_at = now() where id = ${s.id}`;
    }
  });
}
