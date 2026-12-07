import type { Sql } from "../db/client.js";

/**
 * What this API process reports of a service only it can see (today the malware scanner, because every
 * upload is refused while it doesn't answer): one row per host and service in the console's table
 * `platform.service_state` (its migration 0023). The console decides on the alert and the ticket; the
 * portal's writer role may only insert this row and change its state, since and update time (the
 * console's apps/api/sql/platform-grants.sql). "Not needed" (development, tests) reports as fine.
 *
 * A console that is older than the table, or a database where the console isn't set up yet, must not
 * stop the API: the report fails quietly, with a line in the log.
 */
export type ServiceState = "ok" | "off" | "down";

export async function reportServiceState(
  sql: Sql,
  log: { warn(obj: unknown, msg?: string): void },
  host: string,
  service: string,
  state: ServiceState | "not_needed",
): Promise<void> {
  const value: ServiceState = state === "not_needed" ? "ok" : state;
  try {
    await sql`
      insert into platform.service_state (host, service, state) values (${host}, ${service}, ${value})
      on conflict (host, service) do update set
        state = excluded.state,
        since = case when platform.service_state.state = excluded.state then platform.service_state.since else now() end,
        updated_at = now()`;
  } catch (err) {
    log.warn({ err, service }, "service state: could not be reported to the console");
  }
}
