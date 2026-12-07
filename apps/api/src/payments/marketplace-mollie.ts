import type { MollieAccountView } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { PlatformKms } from "../crypto/kms.js";
import { createRoute, tokens, type MollieConfig, type MollieStatus } from "./mollie.js";
import { routeOf } from "./marketplace.js";
import { ownProviderOf } from "./own-providers.js";

/**
 * The marketplace's money through Mollie (ADR 0205): the organisations' connected accounts
 * and the payout run's routes. Access tokens last an hour; the refresh token, sealed with the
 * master key, makes a new one when needed. A resale payout routes the organisation's share from
 * the payments the platform took with Mollie, oldest first. Mollie lets a payment be routed for
 * 90 days only (after that the money stays with the platform), so older payments are left to the
 * manual way, and what can't be routed follows with the next run.
 */

export interface MollieOrganisation {
  organizationId: string;
  profileId: string | null;
  status: MollieStatus | null;
  refreshToken: Buffer;
  /** What the organisation allowed at its last connection (ADR 0270); null for connections made before. */
  scopes: string | null;
}

export async function mollieOrganisation(sql: Sql, tenantId: string): Promise<MollieOrganisation | null> {
  const [r] = await sql<
    {
      organizationId: string | null;
      profileId: string | null;
      status: MollieStatus | null;
      refreshToken: Buffer | null;
      scopes: string | null;
    }[]
  >`
    select mollie_organization as organization_id, mollie_profile_id as profile_id, mollie_status as status, mollie_refresh_token as refresh_token, mollie_scopes as scopes
    from organisation_payments where tenant_id = ${tenantId}`;
  return r?.organizationId && r.refreshToken
    ? {
        organizationId: r.organizationId,
        profileId: r.profileId,
        status: r.status,
        refreshToken: r.refreshToken,
        scopes: r.scopes,
      }
    : null;
}

/**
 * The organisation's connected Mollie account where it sells with it on its own account (ADR 0268)
 * and it takes payments: its organisation, profile and the platform's mode. Null otherwise.
 */
export async function ownMollieAccount(
  sql: Sql,
  config: Config,
  tenantId: string,
): Promise<(MollieOrganisation & { profileId: string; testmode: boolean }) | null> {
  const mollie = config.mollie;
  if (!mollie?.clientId || !mollie.clientSecret) return null;
  const [r, provider, org] = await Promise.all([
    routeOf(sql, tenantId),
    ownProviderOf(sql, tenantId),
    mollieOrganisation(sql, tenantId),
  ]);
  if (r.route !== "own" || provider !== "mollie" || !org?.profileId || !org.status?.payments) return null;
  return { ...org, profileId: org.profileId, testmode: mollie.testmode };
}

const cache = new Map<string, { token: string; until: number }>();

/** An access token for the organisation's account, renewed a few minutes before it ends. */
export async function accessTokenOf(
  deps: { sql: Sql; kms: PlatformKms; config: Config },
  tenantId: string,
): Promise<string> {
  const hit = cache.get(tenantId);
  if (hit && hit.until > Date.now()) return hit.token;
  const mollie = deps.config.mollie;
  const org = await mollieOrganisation(deps.sql, tenantId);
  if (!mollie?.clientId || !mollie.clientSecret || !org) throw new Error("no connected Mollie account");
  const t = await tokens(mollie, { refreshToken: deps.kms.openSecret(org.refreshToken) });
  if (t.refreshToken && t.refreshToken !== deps.kms.openSecret(org.refreshToken)) {
    await deps.sql`update organisation_payments set mollie_refresh_token = ${deps.kms.sealSecret(t.refreshToken)} where tenant_id = ${tenantId}`;
  }
  cache.set(tenantId, { token: t.accessToken, until: Date.now() + Math.max(60, t.expiresIn - 300) * 1000 });
  return t.accessToken;
}
export const forgetAccessToken = (tenantId: string) => cache.delete(tenantId);

export function mollieView(
  m: { allowed: boolean; platformReady: boolean; saleModel: MollieAccountView["saleModel"] },
  org: Pick<MollieOrganisation, "organizationId" | "status"> | null,
): MollieAccountView {
  return {
    allowed: m.allowed,
    platformReady: m.platformReady,
    organizationId: org?.organizationId ?? null,
    status: org?.status ?? null,
    saleModel: m.saleModel,
  };
}

/** Mollie routes a payment for this many days; a day less, so a route asked for on the last one still lands. */
export const ROUTE_DAYS = 89;

/**
 * Pays a released payout by routes from the organisation's Mollie payments of the last
 * `ROUTE_DAYS` days: per payment at most its share less refunds, chargebacks and what was routed
 * before. Returns the routes and how much they paid; nothing routable is an error (booked back).
 */
export async function routeShares(
  sql: Sql,
  mollie: MollieConfig,
  p: { payoutId: string; tenantId: string; amountCents: number; currency: string; statementNumber: string },
): Promise<{ ref: string; paidCents: number }> {
  const [org] = await sql<
    { organization: string | null }[]
  >`select mollie_organization as organization from organisation_payments where tenant_id = ${p.tenantId}`;
  if (!org?.organization) throw new Error("no connected Mollie account");
  const open = await sql<{ id: string; paymentId: string; routable: number }[]>`
    select o.id, o.mollie_payment_id as payment_id,
      (coalesce(sum(e.share_cents), 0) - coalesce((select sum(r.amount_cents) from marketplace_mollie_routes r where r.order_id = o.id), 0))::int as routable
    from orders o join marketplace_entries e on e.order_id = o.id and e.kind in ('sale', 'refund', 'dispute', 'dispute_won')
    where o.tenant_id = ${p.tenantId} and o.payment_provider = 'mollie' and o.stripe_account = 'platform' and o.mollie_payment_id is not null
      and o.paid_at > now() - make_interval(days => ${ROUTE_DAYS}) and upper(o.currency) = 'EUR'
    group by o.id order by o.paid_at`;
  const routes: string[] = [];
  let left = p.amountCents;
  for (const o of open) {
    if (left <= 0) break;
    const amount = Math.min(left, o.routable);
    if (amount <= 0) continue;
    try {
      const routeId = await createRoute(
        mollie,
        mollie.apiKey,
        {
          paymentId: o.paymentId,
          amountCents: amount,
          currency: p.currency,
          organizationId: org.organization,
          description: p.statementNumber,
        },
        `route-${p.payoutId}-${o.id}`,
      );
      await sql`insert into marketplace_mollie_routes (payout_id, order_id, route_id, amount_cents) values (${p.payoutId}, ${o.id}, ${routeId}, ${amount})
        on conflict (route_id) do nothing`;
      routes.push(routeId);
      left -= amount;
    } catch (err) {
      // What was routed stays paid; the rest follows with the next run.
      if (!routes.length) throw err;
      break;
    }
  }
  if (!routes.length) throw new Error("no Mollie payment of the last 89 days left to route");
  return { ref: routes.join(","), paidCents: p.amountCents - left };
}
