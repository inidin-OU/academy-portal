/** The identity fields (name and address) an HR source owns: which ones, refusing changes to them, and writing them. */
import type { HrIdentityField, IdentityFieldSources, IdentityManagement } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { audit } from "../compliance/audit.js";
import { revokedAccountKey, REVOCATION_TTL_SECONDS } from "../auth/plugin.js";
import type { IdentityDirectory } from "../cells/identities.js";
import type { Redis } from "ioredis";

/** A person's identity fields an HR source may own. */
export type IdentityValues = { firstName: string; lastName: string; email: string };
/** A full name split into first names and the last name (the last word). */
export const splitName = (name: string) => {
  const words = name.trim().split(/\s+/);
  return {
    firstName: words.length > 1 ? words.slice(0, -1).join(" ") : (words[0] ?? ""),
    lastName: words.length > 1 ? words.at(-1)! : "",
  };
};
/** Which identity fields of a person HR owns now, and where each field's value came from. */
export async function identityManagement(tx: Tx, userId: string): Promise<IdentityManagement> {
  const [row] = await tx<{ fieldSources: IdentityFieldSources; managedFields: HrIdentityField[] }[]>`
    select u.identity_field_sources as field_sources,
      case when not u.external and u.erased_at is null then coalesce(c.identity_owned_fields,'{}') else '{}'::text[] end as managed_fields
    from users u left join hr_connections c on c.tenant_id=u.tenant_id and c.enabled and c.confirmed_at is not null where u.id=${userId}`;
  return row ?? { managedFields: [], fieldSources: {} };
}
/** Call after taking the tenant lock; directory writers retain HR-owned components. */
export async function filterIdentity(
  tx: Tx,
  userId: string,
  current: IdentityValues,
  change: Partial<IdentityValues>,
  source: "manual" | "scim",
): Promise<Partial<IdentityValues>> {
  const { managedFields } = await identityManagement(tx, userId);
  const rest = { ...change };
  for (const field of managedFields) {
    if (source === "manual" && change[field] !== undefined && change[field] !== current[field])
      throw new HttpError(409, "field_owned_by_hr", "This identity field comes from HR.", { fields: [field] });
    delete rest[field];
  }
  return rest;
}

/** What an HR run writes to one person's identity: the values, the fields that changed and who started the run. */
export interface HrIdentityWrite {
  values: Partial<IdentityValues>;
  changedFields: string[];
  actorId: string | null;
}

/**
 * Writes what HR says of a person's identity and audits it. The sign-in address of a protected role is left out.
 */
export async function writeHrIdentity(
  tx: Tx,
  tenantId: string,
  userId: string,
  { values, changedFields, actorId }: HrIdentityWrite,
) {
  // The sign-in address of a global administrator, accounting or HR is theirs and a global
  // administrator's to change, never an HR source's: the reset link follows the address.
  // The rest of the record follows HR as before.
  if (values.email !== undefined) {
    const [u] = await tx<
      { protectedRole: boolean }[]
    >`select roles && array['global_admin', 'accounting', 'hr']::text[] as protected_role from users where id = ${userId}`;
    if (u?.protectedRole) {
      const { email: _kept, ...rest } = values;
      values = rest;
      changedFields = changedFields.filter((f) => f !== "email");
      await audit(tx, {
        tenantId,
        actorId,
        action: "user.profile_change_refused",
        target: `user:${userId}`,
        details: { source: "hr", fields: ["email"], reason: "protected_role" },
      });
      if (!Object.keys(values).length) return;
    }
  }
  try {
    await tx.savepoint(async (sp) => {
      await sp`select hr_write_identity(${userId},${sp.json(values)})`;
    });
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "23505") throw new HttpError(409, "user_exists", "The address is already used in this organisation.");
    if (code === "AC004")
      throw new HttpError(409, "hr_identity_scope", "The identity cannot be updated in this organisation.");
    throw err;
  }
  if (changedFields.length)
    await audit(tx, {
      tenantId,
      actorId,
      action: "user.profile_changed",
      target: `user:${userId}`,
      details: { source: "hr", fields: changedFields },
    });
}

/** Account and membership are already committed; this durable sweep retries external effects. */
export async function flushHrIdentities(
  deps: { sql: Sql; identities: IdentityDirectory; redis: Redis; config: { cell: { id: string } } },
  tenantId?: string,
) {
  const rows = await deps.sql<{ tenantId: string; userId: string }[]>`select tenant_id,user_id from hr_identity_pending
    ${tenantId ? deps.sql`where tenant_id=${tenantId}` : deps.sql``} order by tenant_id,user_id limit 100`;
  let failure: unknown;
  for (const row of rows)
    await withTenant(deps.sql, { tenantId: row.tenantId }, async (tx) => {
      await tx`select id from tenants where id=${row.tenantId} for update`;
      const [pending] = await tx<{ accountId: string; revokeBefore: string; email: string; erasedAt: Date | null }[]>`
      select p.account_id,p.revoke_before,u.email,u.erased_at from hr_identity_pending p join users u on u.id=p.user_id where p.user_id=${row.userId} for update of p`;
      if (!pending) return;
      if (pending.erasedAt) await deps.identities.removeUser(row.userId);
      else
        await deps.identities.replace(pending.email, {
          tenantId: row.tenantId,
          userId: row.userId,
          cellId: deps.config.cell.id,
        });
      if (Number(pending.revokeBefore) > 0)
        await deps.redis.eval(
          "local before=tonumber(redis.call('GET',KEYS[1]) or '0'); if tonumber(ARGV[1])>before then redis.call('SET',KEYS[1],ARGV[1],'EX',ARGV[2]) end; return 1",
          1,
          revokedAccountKey(pending.accountId),
          pending.revokeBefore,
          REVOCATION_TTL_SECONDS,
        );
      await tx`delete from hr_identity_pending where user_id=${row.userId}`;
    }).catch((err) => {
      failure = err;
    });
  if (failure) throw failure;
}
