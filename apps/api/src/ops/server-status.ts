import type { Sql } from "../db/client.js";
import { scannerState } from "../security/upload-scan.js";
import { reportServiceState } from "./service-state.js";

/*
 * What only the portal's API can see of its services. The server status itself is the admin console's (its ADR
 * 0001), and so is the alarm about the malware scanner (its ADR 0008, here ADR 0468): this process checks whether
 * its scanner answers, because every upload is refused while it doesn't, and reports the state into the console's
 * table platform.service_state. The console decides on the alert on its server status and on the urgent ticket for
 * the platform's team, and clears both when the scanner is back.
 */

/** How often each API process checks its services. */
export const SERVICE_CHECK_EVERY_MS = 5 * 60_000;

export async function reportServices(
  deps: { sql: Sql; log: { warn(obj: unknown, msg?: string): void } },
  host: string,
  state: () => ReturnType<typeof scannerState> = scannerState,
): Promise<void> {
  await reportServiceState(deps.sql, deps.log, host, "malware_scanner", await state());
}
