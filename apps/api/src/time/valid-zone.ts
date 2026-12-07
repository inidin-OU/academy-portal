import type { Sql, Tx } from "../db/client.js";
import { isIanaZone } from "./platform-zone.js";

/**
 * Whether a zone may be stored for a person, an organisation or a connection (ADR 0535, M5): an IANA name that
 * Node knows (isIanaZone: no abbreviations, offsets or Etc/GMT±n) and the database knows too, so that both sides
 * cut the same calendar boundaries with it.
 */
export async function isKnownZone(sql: Sql | Tx, name: string): Promise<boolean> {
  if (!isIanaZone(name)) return false;
  const [row] = await sql`select 1 from pg_timezone_names where name = ${name}`;
  return Boolean(row);
}
