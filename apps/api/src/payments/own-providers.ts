import type { OwnProvider } from "@academy/contracts";
import type { Sql } from "../db/client.js";

/**
 * The provider an organisation sells with on its own account, outside the marketplace (ADR 0259).
 * Stripe until it chooses another. Only a provider whose integration exists and whose account the
 * organisation connected can be chosen: what can't be done isn't offered (ADR 0205).
 * Reached through the owner connection, like `organisation_payments`.
 */
export async function ownProviderOf(sql: Sql, tenantId: string): Promise<OwnProvider> {
  const [row] = await sql<
    { ownProvider: OwnProvider }[]
  >`select own_provider from organisation_payments where tenant_id = ${tenantId}`;
  return row?.ownProvider ?? "stripe";
}

export async function saveOwnProvider(sql: Sql, tenantId: string, provider: OwnProvider): Promise<void> {
  await sql`insert into organisation_payments (tenant_id, own_provider) values (${tenantId}, ${provider})
    on conflict (tenant_id) do update set own_provider = excluded.own_provider`;
}

/** Whether an organisation's account with a provider is connected and can take payments. */
export type OwnProviderReady = (tenantId: string) => Promise<boolean>;

/** The providers an organisation can choose now, in their order. */
export async function ownChoices(
  ready: Partial<Record<OwnProvider, OwnProviderReady>>,
  tenantId: string,
): Promise<OwnProvider[]> {
  const checked = await Promise.all(
    Object.entries(ready).map(async ([p, isReady]) => ((await isReady!(tenantId)) ? (p as OwnProvider) : null)),
  );
  return checked.filter((p): p is OwnProvider => p !== null);
}
