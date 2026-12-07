import type postgres from "postgres";

/**
 * The platform zone for the relay node (the portal's ADR 0535): PLATFORM_TIME_ZONE, Europe/Paris by default,
 * the same setting as the API's. main.ts imports this first, so Node counts in it before anything reads a
 * time, and its database sessions are opened in it. Nothing on the server is changed.
 */
export const platformTimeZone = process.env.PLATFORM_TIME_ZONE?.trim() || "Europe/Paris";

function known(zone: string): boolean {
  if (zone === "UTC") return true;
  if (!zone.includes("/") || zone.startsWith("Etc/")) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

if (!known(platformTimeZone)) {
  console.error(`PLATFORM_TIME_ZONE=${platformTimeZone} is not an IANA time zone such as Europe/Paris (ADR 0535)`);
  process.exit(1);
}
process.env.TZ = platformTimeZone;

/** The zone `name` stands for in Node: two spellings of one zone compare equal. */
function canonicalZone(name: string): string {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return name;
  }
}

/**
 * Both clocks were set by the node itself; another zone means something set them over (a TZ, a time zone on the
 * database role or in the URL), and the node doesn't start on it.
 */
export async function checkClock(sql: postgres.Sql<{}>): Promise<void> {
  const rows = await sql<{ zone: string }[]>`select current_setting('TimeZone') as zone`;
  const database = rows[0]?.zone ?? "";
  const node = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const want = canonicalZone(platformTimeZone);
  if (canonicalZone(database) === want && canonicalZone(node) === want) return;
  console.error(
    `the platform zone is ${platformTimeZone} (PLATFORM_TIME_ZONE), but the database session counts in ${database} and Node in ${node} (ADR 0535)`,
  );
  process.exit(1);
}
