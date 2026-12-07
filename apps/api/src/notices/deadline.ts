import type { Sql } from "../db/client.js";

/**
 * How many days an organisation has to decide a notice about its content before the platform's team
 * takes it over (ADR 0332). One value for the portal and the admin console, which may run on other
 * servers: platform_settings 'contentNoticeOrganisationDays', changed in the admin console and read
 * live. The admin console seeds it (its migration 0020, `on conflict do nothing`) and changes it;
 * CONTENT_NOTICE_ORGANISATION_DAYS is only the fallback while the key is missing. The
 * portal never writes it.
 */
export const NOTICE_DAYS_KEY = "contentNoticeOrganisationDays";

/** A stored value, or null where it isn't a whole number of days between 1 and 60 (the configuration's bounds). */
export const noticeDaysOf = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 60 ? value : null;

/** The deadline in days: the stored one, else the fallback from the configuration. */
export async function noticeOrganisationDays(sql: Sql, startValue: number): Promise<number> {
  const [row] = await sql<{ value: unknown }[]>`select value from platform_settings where key = ${NOTICE_DAYS_KEY}`;
  return noticeDaysOf(row?.value) ?? startValue;
}
