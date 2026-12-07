// The platform's clock (portal ADR 0535). The platform zone is an application setting, PLATFORM_TIME_ZONE, asked
// at installation and Europe/Paris by default; it is never inherited from the server. The application sets it
// itself: Node's zone here (process.env.TZ, before anything reads a time) and every database session's zone
// when it connects (its database client). Nothing is changed on the server, its operating system or the database
// server. The code still never relies on that clock: every calendar boundary names its zone.
//
// This module imports nothing, so set-process-zone.ts can run it before any other module of the API. The console
// keeps an exact copy of this file (the copy guard, portal ADR 0568).

/** The platform zone of an installation that does not set PLATFORM_TIME_ZONE. */
export const DEFAULT_PLATFORM_TIME_ZONE = "Europe/Paris";

/**
 * Whether Node knows `name` as an IANA zone a person or an installation may choose: a region name
 * (`Europe/Paris`, `America/Argentina/Buenos_Aires`) or `UTC`. Abbreviations (`CET`, `EST`), offsets
 * (`+01:00`) and `Etc/GMT±n` are refused: they don't follow daylight saving time and read the wrong way round.
 * The database's own list is the second check, where a database is at hand (start-check.ts).
 */
export function isIanaZone(name: string): boolean {
  if (name === "UTC") return true;
  if (!/^[A-Z][A-Za-z_+-]*(\/[A-Za-z0-9_+-]+){1,2}$/.test(name) || name.startsWith("Etc/")) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The zone Node calls `name`: the same zone under two spellings (`Europe/Kiev`, `Europe/Kyiv`) compares equal. */
export function canonicalZone(name: string): string {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return name;
  }
}

/** PLATFORM_TIME_ZONE, or the default. An unknown zone stops the process with a message saying what to set. */
export function platformTimeZone(env: NodeJS.ProcessEnv = process.env): string {
  const zone = env.PLATFORM_TIME_ZONE?.trim() || DEFAULT_PLATFORM_TIME_ZONE;
  if (!isIanaZone(zone))
    throw new Error(
      `PLATFORM_TIME_ZONE=${zone} is not an IANA time zone such as Europe/Paris (no abbreviations or offsets; ADR 0535)`,
    );
  return zone;
}

/** The zone Node counts local times in now. */
export function nodeTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Sets Node's zone to `zone` for this process. Node takes a TZ set at runtime for every time read after it
 * (also on Windows, where a TZ from Git Bash doesn't reach Node). Returns the zone Node reports afterwards.
 */
export function setProcessZone(zone: string): string {
  process.env.TZ = zone;
  return nodeTimeZone();
}
