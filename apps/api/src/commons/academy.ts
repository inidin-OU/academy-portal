import { randomBytes } from "node:crypto";
import type { Sql } from "../db/client.js";
import { platformTimeZone } from "../time/platform-zone.js";

/**
 * The "Persönliche Akademie" (ADR 0127, concept 4.1): the platform's own organisation in a cell,
 * where the course factory writes its courses. Made on first use; its author is the course factory
 * itself, a user without an account (nobody signs in as it).
 */
export async function personalAcademy(
  sql: Sql,
  cell: { id: string; region: string },
): Promise<{ tenantId: string; authorId: string }> {
  const [kept] = await sql<
    { tenantId: string; authorId: string }[]
  >`select tenant_id, author_id from personal_academies where cell_id = ${cell.id}`;
  if (kept) return kept;
  const slug = `akademie-${cell.id}`
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .slice(0, 60);
  return sql.begin(async (tx) => {
    // Another node may be making it at the same moment: the first one wins, the other takes it.
    await tx`select pg_advisory_xact_lock(hashtext('personal_academy'))`;
    const [again] = await tx<
      { tenantId: string; authorId: string }[]
    >`select tenant_id, author_id from personal_academies where cell_id = ${cell.id}`;
    if (again) return again;
    // Never another organisation's: a slug that is taken gets a suffix. Its zone is the platform's own (ADR 0535,
    // stage 1), written out, not the column's default.
    let tenantId: string | undefined;
    for (let attempt = 0; !tenantId && attempt < 5; attempt++) {
      const wish = attempt ? `${slug}-${randomBytes(3).toString("hex")}` : slug;
      const [row] = await tx<{ id: string }[]>`
        insert into tenants (slug, name, region, cell_id, audience, audience_set_at, time_zone)
        values (${wish}, 'Persönliche Akademie', ${cell.region}, ${cell.id}, 'external', now(), ${platformTimeZone()})
        on conflict (slug) do nothing returning id
      `;
      tenantId = row?.id;
    }
    if (!tenantId) throw new Error("no free slug for the personal academy");
    // The owner connection writes the platform's own organisation directly.
    const [u] = await tx<{ id: string }[]>`
      insert into users (tenant_id, email, name, roles, locale) values (${tenantId}, 'course-factory@academy.invalid', 'Kursfabrik', '{trainer}', 'de')
      on conflict (tenant_id, email) do update set name = users.name returning id
    `;
    const author = u!.id;
    await tx`insert into personal_academies (cell_id, tenant_id, author_id) values (${cell.id}, ${tenantId}, ${author})`;
    return { tenantId, authorId: author };
  }) as Promise<{ tenantId: string; authorId: string }>;
}
