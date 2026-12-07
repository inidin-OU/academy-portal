import type { Sql } from "../db/client.js";
import { now as clockNow } from "../time/clock.js";
import { addMonthKeys, companyMonth, companyPeriod } from "../time/company.js";
import { bucketSql } from "../time/sql.js";
import { zoneOf } from "../time/zones.js";

/**
 * The monthly active recipients of the service (Art. 24(2) and (3) DSA, ADR 0331): every hour the
 * API notes who signed in this month or last (accounts, free learners included, and memberships
 * without an account), once per month and recipient, and sums each month up in
 * dsa_recipient_months. The admin console reads the sums and averages the last six full months.
 *
 * A session lasts at most JWT_TTL (8 hours), so using the portal in a month means signing in that
 * month: the latest sign-in of each account is enough, read again every hour. Left out and counted
 * apart: the platform's own team and the test accounts of maintenance windows. The country is the
 * seat of the account's organisation where the account belongs to one; for everyone else it is
 * unknown, and the console counts unknown as in the EU. The ids of a month go once it can't change
 * any more (two months on); its sums stay.
 */

/** The EU's 27 member states (ISO 3166-1 alpha-2): the DSA counts recipients in the Union. */
export const EU_COUNTRIES = [
  "AT",
  "BE",
  "BG",
  "CY",
  "CZ",
  "DE",
  "DK",
  "EE",
  "ES",
  "FI",
  "FR",
  "GR",
  "HR",
  "HU",
  "IE",
  "IT",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SE",
  "SI",
  "SK",
] as const;

/**
 * Notes this month's and last month's recipients and sums the two months up. The months are the company's (ADR 0535,
 * stage 3): the platform reports these figures, so they count in UTC.
 */
export async function countRecipients(sql: Sql, now = clockNow()): Promise<{ month: string; recipients: number }> {
  const zone = zoneOf("company");
  const current = companyPeriod("month", now).key;
  const previousMonth = companyMonth(addMonthKeys(current.slice(0, 7), -1));
  const previous = previousMonth.key;
  return sql.begin(async (tx) => {
    // The platform's team has no portal account (ADR 0450): only the maintenance test accounts stay out.
    const excluded = tx`(exists (select 1 from maintenance_windows w where a.id = any(w.test_accounts)))`;
    // Accounts: free learners, the platform's own accounts and the organisations' staff accounts.
    await tx`
      insert into dsa_active_recipients (month, recipient, country, excluded)
      select ${bucketSql(tx, "month", "a.last_sign_in_at", zone)}, a.id, p.seat_country, ${excluded}
      from accounts a left join organisation_profiles p on p.tenant_id = a.tenant_id
      where a.last_sign_in_at >= ${previousMonth.start} and a.last_sign_in_at <= ${now}
        and a.email not like '%.invalid'
      on conflict (month, recipient) do update set country = coalesce(excluded.country, dsa_active_recipients.country), excluded = excluded.excluded`;
    // Memberships without an account (people an LMS or a directory created), counted by the membership.
    await tx`
      insert into dsa_active_recipients (month, recipient, country)
      select ${bucketSql(tx, "month", "u.last_sign_in_at", zone)}, u.id, p.seat_country
      from users u left join organisation_profiles p on p.tenant_id = u.tenant_id
      where u.account_id is null and u.erased_at is null
        and u.last_sign_in_at >= ${previousMonth.start} and u.last_sign_in_at <= ${now}
      on conflict (month, recipient) do update set country = coalesce(excluded.country, dsa_active_recipients.country)`;
    await tx`
      insert into dsa_recipient_months (month, recipients, outside_eu, unknown, excluded, computed_at)
      select m.month,
        count(r.recipient) filter (where not r.excluded)::int,
        count(r.recipient) filter (where not r.excluded and r.country is not null and r.country <> all(${EU_COUNTRIES as unknown as string[]}::text[]))::int,
        count(r.recipient) filter (where not r.excluded and r.country is null)::int,
        count(r.recipient) filter (where r.excluded)::int,
        now()
      from (values (${previous}::date), (${current}::date)) as m (month)
        left join dsa_active_recipients r on r.month = m.month
      group by m.month
      on conflict (month) do update set recipients = excluded.recipients, outside_eu = excluded.outside_eu, unknown = excluded.unknown,
        excluded = excluded.excluded, computed_at = excluded.computed_at`;
    // A month two months back can't change any more: its sums stay, its ids go.
    await tx`delete from dsa_active_recipients where month < ${previous}::date`;
    const [row] = await tx<
      { recipients: number }[]
    >`select recipients from dsa_recipient_months where month = ${current}::date`;
    return { month: current, recipients: row?.recipients ?? 0 };
  });
}
