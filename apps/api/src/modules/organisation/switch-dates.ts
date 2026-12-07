import type { Locale } from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { addMonths, localDay, startOfLocalDay } from "../../time/calendar.js";
import { now } from "../../time/clock.js";
import { zoneOfTenant } from "../../time/zones.js";

/**
 * The days of an organisation's switch of provider (Data Act Art. 25, Terms § 11) in its own zone (ADR 0535, stage 2,
 * W9): it starts at midnight of the day it chose there, between its today and two months on, and the request keeps
 * the zone.
 */
export async function switchStart(sql: Sql, tenantId: string, switchAt: string): Promise<{ at: Date; zone: string }> {
  const zone = await zoneOfTenant(sql, tenantId);
  const today = localDay(zone, now());
  if (switchAt < today || switchAt > addMonths(today, 2))
    throw new HttpError(400, "switch_date_invalid", "the switch starts between today and 2 months from now");
  return { at: startOfLocalDay(zone, switchAt), zone };
}

/**
 * Keeps a switch: 30 days' transition and 30 more to retrieve the data, calendar days in the organisation's zone, and
 * never earlier than the table's checks count them (calendar days in the session's zone): where the two zones change
 * their clocks on different days, the later end holds. 30 × 24 h once fell an hour short over the end of daylight
 * saving time, and the database refused the request. The request's time comes from the same clock as its days.
 */
export async function insertSwitch(
  tx: Tx,
  s: { tenantId: string; userId: string; at: Date; zone: string },
): Promise<{ transitionUntil: Date; retrieveUntil: Date }> {
  const [dates] = await tx<{ transitionUntil: Date; retrieveUntil: Date }[]>`
    with t as (select greatest(((${s.at}::timestamptz at time zone ${s.zone}) + interval '30 days') at time zone ${s.zone},
      ${s.at}::timestamptz + interval '30 days') as transition_until)
    insert into organisation_switch_requests (tenant_id, requested_by, requested_at, switch_at, transition_until, retrieve_until, customer_time_zone)
    select ${s.tenantId}, ${s.userId}, ${now()}, ${s.at}, t.transition_until,
      greatest(((t.transition_until at time zone ${s.zone}) + interval '30 days') at time zone ${s.zone}, t.transition_until + interval '30 days'),
      ${s.zone}
    from t returning transition_until, retrieve_until`;
  return dates!;
}

/** A date for a mail about the organisation's request, in the zone it kept, named: "1 December 2027 (America/New_York)". */
export const dayInZone = (d: Date, locale: Locale, zone: string) =>
  `${d.toLocaleDateString(locale, { dateStyle: "long", timeZone: zone })} (${zone})`;
