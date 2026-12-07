import { KitChecklist, type KitCheckKind } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { StoredCheck } from "./rules.js";

/** A block version's check list (ADR 0505): kept with the version, read by the units check and the repairs. */
export async function saveChecklist(sql: Sql, versionId: string, checklist: KitChecklist): Promise<void> {
  await sql`update kit_block_versions set checklist = ${sql.json(checklist as never)} where id = ${versionId}`;
}

export async function loadChecklist(sql: Sql, versionId: string): Promise<KitChecklist | null> {
  const [row] = await sql<{ checklist: unknown }[]>`select checklist from kit_block_versions where id = ${versionId}`;
  return row?.checklist ? KitChecklist.parse(row.checklist) : null;
}

/**
 * A check as stored, with the hash of the text it was made on (ADR 0505 part 4): a passed check a
 * repair left alone is carried over to the new text instead of being made again.
 */
export async function storedCheck(sql: Sql, versionId: string, kind: KitCheckKind): Promise<StoredCheck | null> {
  const [row] = await sql<{ check: StoredCheck | null }[]>`
    select checks -> ${kind}::text as check from kit_block_versions where id = ${versionId}`;
  return row?.check ?? null;
}

/** The hash of a version's text as stored, which its checks are bound to. */
export async function textHash(sql: Sql, versionId: string): Promise<string> {
  const [row] = await sql<{ bodyHash: string }[]>`select body_hash from kit_block_versions where id = ${versionId}`;
  return row?.bodyHash ?? "";
}
