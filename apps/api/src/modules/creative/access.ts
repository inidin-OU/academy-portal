import type { CreativeScope, CreativeMemberRole, Role } from "@academy/contracts";
import { accountIdOf } from "../../auth/accounts.js";
import type { Claims } from "../../auth/plugin.js";
import type { Sql, Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound } from "../../errors.js";

export interface CreativeActor {
  accountId: string;
  accountTenantId: string | null;
  userId: string | null;
  tenantId: string | null;
  roles: Role[];
  external: boolean;
}

/** Identity lookup only: never use the owner connection to load creative content. */
export async function creativeActor(sql: Sql, claims: Claims): Promise<CreativeActor> {
  // An access token's session names the person, not their account (ADR 0175): look the account up.
  const accountId = await accountIdOf(sql, claims);
  if (!accountId) throw new HttpError(403, "no_sign_in", "Creative Space requires an Academy account");
  const [account] = await sql<{ id: string; tenantId: string | null }[]>`
    select a.id, a.tenant_id from accounts a where a.id = ${accountId}
  `;
  if (!account) throw new HttpError(401, "unauthenticated", "account is no longer active");
  const actor: CreativeActor = {
    accountId: account.id,
    accountTenantId: account.tenantId,
    userId: null,
    tenantId: null,
    roles: [],
    external: false,
  };
  if (claims.tid && claims.kind !== "account") {
    const [user] = await sql<{ id: string; tenantId: string; roles: Role[]; external: boolean }[]>`
      select id, tenant_id, roles, external from users where id = ${claims.sub} and tenant_id = ${claims.tid}
        and account_id = ${account.id} and erased_at is null and suspended_at is null
    `;
    if (!user || (account.tenantId && account.tenantId !== user.tenantId)) throw forbidden();
    Object.assign(actor, { userId: user.id, tenantId: user.tenantId, roles: user.roles, external: user.external });
  } else if (account.tenantId) throw forbidden();
  return actor;
}

export function creativeScope(
  actor: CreativeActor,
  scope: CreativeScope,
): { key: string; tenantId: string | null; principalId: string } {
  if (scope === "platform") {
    if (actor.accountTenantId) throw forbidden();
    return { key: "platform", tenantId: null, principalId: actor.accountId };
  }
  if (!actor.tenantId || !actor.userId) throw forbidden();
  return { key: actor.tenantId, tenantId: actor.tenantId, principalId: actor.userId };
}

/** Both identities are validated above. Every content query runs behind creative RLS. */
export function withCreative<T>(sql: Sql, actor: CreativeActor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`set local role academy_app`;
    await tx`select set_config('app.creative_account_id', ${actor.accountId}, true),
      set_config('app.creative_user_id', ${actor.userId ?? ""}, true),
      set_config('app.creative_tenant_id', ${actor.tenantId ?? ""}, true),
      set_config('app.tenant_id', ${actor.tenantId ?? ""}, true),
      set_config('app.user_id', ${actor.userId ?? ""}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

export async function requireCreativeMember(tx: Tx, id: string, manage = false, writable = false) {
  const [space] = await tx<
    { id: string; scope: CreativeScope; tenantId: string | null; status: string; role: CreativeMemberRole }[]
  >`
    select id, scope, tenant_id, status, creative_member_role(id) as role from creative_spaces where id = ${id}
  `;
  if (!space?.role) throw notFound("creative space");
  if (manage && !["owner", "trainer"].includes(space.role)) throw forbidden();
  if (writable && space.status !== "active") throw new HttpError(409, "archived", "this space is archived");
  return space;
}

export async function creativeEvent(
  tx: Tx,
  actor: CreativeActor,
  space: { id: string; scope: CreativeScope },
  type: string,
  targetId?: string,
) {
  await tx`insert into creative_events (space_id, actor_id, type, data)
    values (${space.id}, ${space.scope === "platform" ? actor.accountId : actor.userId!}, ${type},
      jsonb_build_object('targetId', ${targetId ?? space.id}::text))`;
}
