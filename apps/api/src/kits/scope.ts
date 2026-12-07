import type { Sql } from "../db/client.js";
import { notFound } from "../errors.js";

/** What a route of the course factory names by its id. */
export type KitPart = "topic" | "version" | "job" | "composition" | "source";

/**
 * Whose a part of the course factory is (ADR 0245): its topic's owner, an organisation or the
 * platform (null). A source is its owner's entry, or the shared register's (null). Undefined when it
 * isn't there.
 */
async function ownerOf(sql: Sql, kind: KitPart, id: string): Promise<string | null | undefined> {
  const rows =
    kind === "topic"
      ? await sql<{ tenantId: string | null }[]>`select tenant_id from kit_topics where id = ${id}`
      : kind === "version"
        ? await sql<{ tenantId: string | null }[]>`
            select t.tenant_id from kit_block_versions v join kit_blocks b on b.id = v.block_id join kit_topics t on t.id = b.topic_id where v.id = ${id}`
        : kind === "job"
          ? await sql<
              { tenantId: string | null }[]
            >`select t.tenant_id from kit_jobs j join kit_topics t on t.id = j.topic_id where j.id = ${id}`
          : kind === "composition"
            ? await sql<{ tenantId: string | null }[]>`
                select t.tenant_id from kit_compositions c join kit_projects p on p.id = c.project_id join kit_topics t on t.id = p.topic_id where c.id = ${id}`
            : await sql<{ tenantId: string | null }[]>`select tenant_id from kit_sources where id = ${id}`;
  return rows[0] ? rows[0].tenantId : undefined;
}

/** Refuses what belongs to someone else as if it weren't there: the platform's team doesn't see an organisation's, nor one organisation another's. */
export async function inScope(sql: Sql, kind: KitPart, id: string, owner: string | null): Promise<void> {
  const of = await ownerOf(sql, kind, id);
  if (of === undefined || of !== owner) throw notFound(kind);
}
