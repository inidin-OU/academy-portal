import type { IdentityDirectory } from "../cells/identities.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";

/** Domain-separated HMAC using the existing stable identity pepper, never an unkeyed HR ID hash. */
export function hrIdentityHash(
  identities: Pick<IdentityDirectory, "hash">,
  tenantId: string,
  connectionId: string,
  externalId: string,
): string {
  // Hex preserves case-sensitive source IDs through IdentityDirectory's email normalisation.
  return identities.hash(`hr-erasure:${tenantId}:${connectionId}:${Buffer.from(externalId).toString("hex")}`);
}

const ownItems = (tx: Tx, userId: string) => tx`(
  i.user_id = ${userId}
  or (i.user_id is null and (
    i.email = (select email from users where id = ${userId})
    or exists (select 1 from hr_person_links l where l.user_id = ${userId}
      and l.connection_id = r.connection_id and l.external_id = i.external_id)
  ))
)`;

export async function exportHrData(tx: Tx, userId: string) {
  const [pending] = await tx`select revoke_before from hr_identity_pending where user_id=${userId}`;
  return {
    ...(pending ? { pendingIdentity: pending } : {}),
    links: await tx`select c.kind as provider, l.external_id, l.missing, l.suspended_by_hr
      from hr_person_links l join hr_connections c on c.id = l.connection_id where l.user_id = ${userId}`,
    history: await tx`select i.external_id, i.email, i.action, i.fields, i.message,
      r.mode, r.trigger, r.status, r.started_at, r.finished_at
      from hr_run_items i join hr_runs r on r.id = i.run_id where ${ownItems(tx, userId)}
      order by r.started_at, i.id`,
  };
}

/** Called under the same tenant lock as HR comparison and membership erasure. */
export async function eraseHrData(
  tx: Tx,
  tenantId: string,
  userId: string,
  identities: Pick<IdentityDirectory, "hash">,
): Promise<Record<string, number>> {
  const links = await tx<
    { connectionId: string; externalId: string }[]
  >`select connection_id, external_id from hr_person_links where user_id = ${userId}
    union select r.connection_id, i.external_id from hr_run_items i join hr_runs r on r.id = i.run_id where ${ownItems(tx, userId)}`;
  for (const link of links)
    await tx`insert into hr_erased_people (tenant_id, connection_id, identity_hash)
    values (${tenantId}, ${link.connectionId}, ${hrIdentityHash(identities, tenantId, link.connectionId, link.externalId)}) on conflict do nothing`;
  // Includes preview records whose user_id was null before the person was first provisioned.
  const items = await tx`delete from hr_run_items i using hr_runs r where i.run_id = r.id and ${ownItems(tx, userId)}`;
  const removed = await tx`delete from hr_person_links where user_id = ${userId}`;
  const pending = await tx`delete from hr_identity_pending where user_id = ${userId}`;
  return { hrRunItems: items.count, hrPersonLinks: removed.count, hrIdentityPending: pending.count };
}

/** Upgrade repair for erasures made before HR data participated in the shared erasure path. */
export async function scrubErasedHrPeople(sql: Sql, identities: Pick<IdentityDirectory, "hash">): Promise<void> {
  const people = await sql<
    { tenantId: string; id: string }[]
  >`select u.tenant_id, u.id from users u where u.erased_at is not null
    and (exists (select 1 from hr_person_links l where l.user_id = u.id) or exists (select 1 from hr_run_items i where i.user_id = u.id))
    order by u.id limit 100`;
  for (const person of people)
    await withTenant(sql, { tenantId: person.tenantId }, async (tx) => {
      await tx`select id from tenants where id = ${person.tenantId} for update`;
      await eraseHrData(tx, person.tenantId, person.id, identities);
    });
}
