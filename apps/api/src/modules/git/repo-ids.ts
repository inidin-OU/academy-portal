import type { Sql } from "../../db/client.js";

/** Every repository id on this installation, for removing what lost its row. */
export async function knownRepoIds(sql: Sql): Promise<Set<string>> {
  const rows = await sql<{ id: string }[]>`select id from git_repos`;
  return new Set(rows.map((r) => r.id));
}
