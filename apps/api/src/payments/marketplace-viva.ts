import type { FastifyBaseLogger } from "fastify";
import type { Sql } from "../db/client.js";
import { recordDispute, recordDisputeWon } from "./marketplace-balances.js";
import {
  accountStatus,
  createIsvSource,
  getTransaction,
  transfer,
  VivaError,
  type VivaAccountStatus,
  type VivaConfig,
} from "./viva.js";

/**
 * The marketplace's money through Viva.com (ADR 0205). With resale the payments are in the
 * platform's marketplace account, and a payout run transfers each share to the organisation's
 * connected account at once; Viva pays it on to the organisation's bank on the schedule set there.
 * With agency the organisation is a merchant of the platform's ISV account and was paid itself:
 * there is nothing to pay out (Viva pays the platform its ISV fees monthly).
 */

export interface VivaOrganisation {
  accountId: string;
  kind: "marketplace" | "isv";
  invitationUrl: string | null;
  merchantId: string | null;
  sourceCode: string | null;
  status: VivaAccountStatus | null;
}

export async function vivaOrganisation(sql: Sql, tenantId: string): Promise<VivaOrganisation | null> {
  const [r] = await sql<
    (Omit<VivaOrganisation, "accountId" | "kind"> & {
      accountId: string | null;
      kind: VivaOrganisation["kind"] | null;
    })[]
  >`
    select viva_account_id as account_id, viva_account_kind as kind, viva_invitation_url as invitation_url, viva_merchant_id as merchant_id,
      viva_source_code as source_code, viva_status as status
    from organisation_payments where tenant_id = ${tenantId}`;
  return r?.accountId && r.kind ? { ...r, accountId: r.accountId, kind: r.kind } : null;
}

/** The payment source Academy opens in each ISV merchant's account: Viva sends buyers back to Academy from it. */
export const ACADEMY_SOURCE = "academy";

/**
 * Reads the organisation's account at Viva again. An ISV merchant gets its merchant id once Viva
 * verified it, and then Academy's payment source in its account (Viva's return addresses).
 */
export async function refreshStatus(
  sql: Sql,
  cfg: VivaConfig,
  apiUrl: string,
  tenantId: string,
): Promise<VivaAccountStatus | null> {
  const org = await vivaOrganisation(sql, tenantId);
  if (!org) return null;
  const status = await accountStatus(cfg, org.kind, org.accountId);
  let sourceCode = org.sourceCode;
  if (org.kind === "isv" && status.merchantId && !sourceCode) {
    const api = new URL(apiUrl);
    await createIsvSource(cfg, {
      merchantId: status.merchantId,
      sourceCode: ACADEMY_SOURCE,
      domain: api.host,
      pathSuccess: `${api.pathname.replace(/\/$/, "")}/v1/payments/viva/return`,
      pathFail: `${api.pathname.replace(/\/$/, "")}/v1/payments/viva/failed`,
    });
    sourceCode = ACADEMY_SOURCE;
  }
  await sql`update organisation_payments set viva_status = ${sql.json(status as never)}, viva_merchant_id = ${status.merchantId ?? org.merchantId},
    viva_source_code = ${sourceCode} where tenant_id = ${tenantId}`;
  return status;
}

export async function tenantOfAccount(sql: Sql, accountId: string): Promise<string | null> {
  const [r] = await sql<
    { tenantId: string }[]
  >`select tenant_id from organisation_payments where viva_account_id = ${accountId}`;
  return r?.tenantId ?? null;
}

/**
 * Pays a released payout through Viva: the share is transferred from the platform's balance to the
 * organisation's connected account. Viva keeps no idempotency key, so a payout transferred before
 * (a run released again after an error) is not transferred a second time.
 */
export async function payViva(
  sql: Sql,
  cfg: VivaConfig,
  p: { payoutId: string; tenantId: string; amountCents: number; statementNumber: string },
): Promise<{ ref: string; paidCents: number }> {
  const [done] = await sql<
    { transferId: string; amountCents: number }[]
  >`select transfer_id, amount_cents from marketplace_viva_moves where payout_id = ${p.payoutId}`;
  if (done) return { ref: done.transferId, paidCents: done.amountCents };
  const org = await vivaOrganisation(sql, p.tenantId);
  if (org?.kind !== "marketplace" || !org.status?.verified)
    throw new Error("the organisation's Viva account can't be paid yet");
  let transferId: string;
  try {
    transferId = await transfer(cfg, {
      connectedAccountId: org.accountId,
      amountCents: p.amountCents,
      description: p.statementNumber,
    });
  } catch (err) {
    if (err instanceof VivaError && err.status === 452)
      throw new Error("Viva refused the transfer: the platform's Viva balance is too low");
    throw err;
  }
  await sql`insert into marketplace_viva_moves (payout_id, tenant_id, transfer_id, amount_cents) values (${p.payoutId}, ${p.tenantId}, ${transferId}, ${p.amountCents})
    on conflict do nothing`;
  return { ref: transferId, paidCents: p.amountCents };
}

/** Viva's states of a disputed transaction (claimed, awaiting the response, in progress, lost); MW: won. */
const DISPUTED = ["M", "MA", "MI", "ML"];

/**
 * Chargebacks: Viva reports them only in the transaction's state. Every paid Viva order of the
 * last 180 days is read back; a state that turned disputed books a dispute, a won one its reversal.
 * With agency the organisation's own Viva account bore it (booked as settled there).
 */
export async function sweepDisputes(sql: Sql, cfg: VivaConfig, log: Pick<FastifyBaseLogger, "warn">): Promise<void> {
  const rows = await sql<
    {
      id: string;
      amountCents: number;
      transactionId: string;
      merchantId: string | null;
      state: string | null;
      saleModel: string;
    }[]
  >`
    select id, amount_cents, viva_transaction_id as transaction_id, viva_merchant_id as merchant_id, viva_state as state, sale_model from orders
    where payment_provider = 'viva' and viva_transaction_id is not null and status in ('paid', 'refunded') and paid_at > now() - interval '180 days'
      -- On the organisation's own account (ADR 0271) there is no balance to book a chargeback in.
      and stripe_account <> 'organisation'
    order by paid_at desc limit 2000`;
  for (const o of rows) {
    if (o.merchantId ? !cfg.isv : !cfg.marketplace) continue;
    try {
      const t = await getTransaction(cfg, o.transactionId, o.merchantId);
      if (t.statusId === o.state) continue;
      const atViva = o.saleModel === "agency";
      if (DISPUTED.includes(t.statusId))
        await recordDispute(
          sql,
          o.id,
          { id: `viva:${o.transactionId}`, amountCents: o.amountCents, feeCents: 0 },
          atViva,
        );
      else if (t.statusId === "MW") await recordDisputeWon(sql, `viva:${o.transactionId}`, atViva);
      await sql`update orders set viva_state = ${t.statusId} where id = ${o.id}`;
    } catch (err) {
      log.warn({ err, order: o.id }, "viva transaction not read back");
    }
  }
}
