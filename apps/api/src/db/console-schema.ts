import type { Sql, Tx } from "./client.js";

/**
 * The admin console's schema `platform` (ADR 0449, 0467): the operator's tables and the platform's own rows of
 * the AI, the knowledge providers, the live-mode approvals and the tickets. On a server the console is installed
 * first and makes it; a Docker installation runs without it until the console is installed beside it
 * (docs/install.md, "With Docker"). Code that names one of its tables or functions asks here first and takes
 * the neutral answer where it isn't there (nothing set up, nothing approved, nothing to erase), as
 * realtime/rtc-targets.ts does for the RTC targets.
 */

/** Whether the console's schema has this table (read from the catalog, whatever the role may do with it). */
export async function consoleHas(db: Sql | Tx, table: string): Promise<boolean> {
  const [row] = await db<{ there: boolean }[]>`select to_regclass(${`platform.${table}`}) is not null as there`;
  return Boolean(row?.there);
}

/** The rows a query on one of the console's tables gives, none where the table isn't there. */
export async function fromConsole<T extends object>(
  db: Sql | Tx,
  table: string,
  query: (db: Sql | Tx) => Promise<readonly T[]>,
): Promise<readonly T[]> {
  return (await consoleHas(db, table)) ? query(db) : [];
}

/**
 * Whether the console's ticket functions (its ADR 0004: tickets_erase_*, tickets_sweep*) are to be called.
 * Where the console's schema is there, always: a missing function then stops the erasure, as it should.
 * Without it, nobody could have written a ticket, so there is nothing of the console's to erase or sweep
 * (false). Tickets the portal still keeps in its own schema from before the move (ADR 0457) are the console's
 * to erase: without it they can't be, and that stops the erasure instead of passing them over.
 */
export async function consoleTickets(db: Sql | Tx): Promise<boolean> {
  const [row] = await db<{ console: boolean; own: boolean }[]>`
    select to_regnamespace('platform') is not null as console, to_regclass('public.support_tickets') is not null as own`;
  if (row?.console) return true;
  if (row?.own) {
    const [kept] = await db<{ any: boolean }[]>`select exists (select from public.support_tickets) as any`;
    if (kept?.any)
      throw new Error(
        "tickets in the portal's own schema, but no admin console in this database to erase them: install the console (docs/install.md)",
      );
  }
  return false;
}
