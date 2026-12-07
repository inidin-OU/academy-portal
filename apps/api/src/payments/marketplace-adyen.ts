import type { Sql } from "../db/client.js";
import { payoutFailedAtProvider } from "./marketplace-runs.js";
import {
  bankPayout,
  getAccountHolder,
  internalTransfer,
  statusOf,
  type AdyenAccountStatus,
  type AdyenConfig,
} from "./adyen.js";

/**
 * The marketplace's money through Adyen for Platforms (ADR 0205). With agency the payment was
 * split at once: the organisation's share is in its balance account. With resale it is in the
 * platform's, and the payout run transfers it first (internal transfer). Then the run pays the
 * organisation's balance account out to its verified bank account. Transfers are asynchronous:
 * Adyen's transfer webhooks report them booked, failed or returned, and a failed payout is booked
 * back. Money moved internally but not paid out (a payout that failed) is paid with the next run
 * without moving it again.
 */

export interface AdyenOrganisation {
  legalEntityId: string;
  accountHolderId: string;
  balanceAccountId: string;
  status: AdyenAccountStatus | null;
}

export async function adyenOrganisation(sql: Sql, tenantId: string): Promise<AdyenOrganisation | null> {
  const [r] = await sql<
    {
      legalEntityId: string | null;
      accountHolderId: string | null;
      balanceAccountId: string | null;
      status: AdyenAccountStatus | null;
    }[]
  >`
    select adyen_legal_entity_id as legal_entity_id, adyen_account_holder_id as account_holder_id, adyen_balance_account_id as balance_account_id, adyen_status as status
    from organisation_payments where tenant_id = ${tenantId}`;
  return r?.legalEntityId && r.accountHolderId && r.balanceAccountId
    ? {
        legalEntityId: r.legalEntityId,
        accountHolderId: r.accountHolderId,
        balanceAccountId: r.balanceAccountId,
        status: r.status,
      }
    : null;
}

/** Reads the organisation's account holder at Adyen again: its state, its capabilities, its bank account. */
export async function refreshStatus(sql: Sql, cfg: AdyenConfig, tenantId: string): Promise<AdyenAccountStatus | null> {
  const org = await adyenOrganisation(sql, tenantId);
  if (!org) return null;
  const status = statusOf(await getAccountHolder(cfg, org.accountHolderId));
  await sql`update organisation_payments set adyen_status = ${sql.json(status as never)} where tenant_id = ${tenantId}`;
  return status;
}

export async function tenantOfAccountHolder(sql: Sql, accountHolderId: string): Promise<string | null> {
  const [r] = await sql<
    { tenantId: string }[]
  >`select tenant_id from organisation_payments where adyen_account_holder_id = ${accountHolderId}`;
  return r?.tenantId ?? null;
}

/**
 * What is in the organisation's balance account and not paid out yet, as far as Academy's records
 * tell (reading the balance would need the organisation's own access): the available shares of its
 * agency sales through Adyen (split into it at payment), plus the platform's transfers, less payouts.
 */
async function inBalanceAccount(sql: Sql, tenantId: string): Promise<number> {
  const [r] = await sql<{ cents: number }[]>`
    select ((select coalesce(sum(e.share_cents), 0) from marketplace_entries e join orders o on o.id = e.order_id
             where e.tenant_id = ${tenantId} and o.payment_provider = 'adyen' and o.sale_model = 'agency'
               and e.kind in ('sale', 'refund', 'dispute', 'dispute_won') and e.available_at <= now())
          + (select coalesce(sum(amount_cents), 0) from marketplace_adyen_moves where tenant_id = ${tenantId} and kind = 'internal' and status <> 'failed')
          - (select coalesce(sum(amount_cents), 0) from marketplace_adyen_moves where tenant_id = ${tenantId} and kind = 'bank' and status <> 'failed'))::int as cents`;
  return Math.max(0, r?.cents ?? 0);
}

/**
 * Pays a released payout through Adyen: what isn't in the organisation's balance account yet
 * (resale shares, less what an earlier run moved and didn't pay out) is transferred from the
 * platform's, then the balance account is paid out to the organisation's bank account.
 */
export async function payAdyen(
  sql: Sql,
  cfg: AdyenConfig,
  p: { payoutId: string; tenantId: string; amountCents: number; currency: string; statementNumber: string },
): Promise<{ ref: string; paidCents: number }> {
  const org = await adyenOrganisation(sql, p.tenantId);
  if (!org?.status?.payouts || !org.status.transferInstrumentId)
    throw new Error("the organisation's Adyen account can't be paid out yet");
  const there = await inBalanceAccount(sql, p.tenantId);
  const missing = Math.max(0, p.amountCents - there);
  if (missing > 0) {
    const t = await internalTransfer(cfg, {
      to: org.balanceAccountId,
      amountCents: missing,
      currency: p.currency,
      reference: `academy-${p.payoutId}-share`,
      description: p.statementNumber,
    });
    const failed = t.status === "refused" || t.status === "failed";
    await sql`insert into marketplace_adyen_moves (payout_id, tenant_id, kind, transfer_id, amount_cents, status, failed_reason)
      values (${p.payoutId}, ${p.tenantId}, 'internal', ${t.id}, ${missing}, ${failed ? "failed" : t.status === "booked" ? "succeeded" : "created"}, ${failed ? t.reason : null})
      on conflict (transfer_id) do nothing`;
    if (failed)
      throw new Error(`Adyen refused the transfer to the organisation's balance account: ${t.reason ?? t.status}`);
  }
  const wire = await bankPayout(cfg, {
    from: org.balanceAccountId,
    transferInstrumentId: org.status.transferInstrumentId,
    amountCents: p.amountCents,
    currency: p.currency,
    reference: `academy-${p.payoutId}-payout`,
    description: p.statementNumber,
  });
  const failed = wire.status === "refused" || wire.status === "failed";
  await sql`insert into marketplace_adyen_moves (payout_id, tenant_id, kind, transfer_id, amount_cents, status, failed_reason)
    values (${p.payoutId}, ${p.tenantId}, 'bank', ${wire.id}, ${p.amountCents}, ${failed ? "failed" : wire.status === "booked" ? "succeeded" : "created"}, ${failed ? wire.reason : null})
    on conflict (transfer_id) do nothing`;
  // What was moved stays in the organisation's balance account for the next run.
  if (failed) throw new Error(`Adyen refused the payout: ${wire.reason ?? wire.status}`);
  return { ref: wire.id, paidCents: p.amountCents };
}

/**
 * A transfer's state from Adyen's transfer webhook. Booked or credited: done. Refused, failed or
 * returned: an internal transfer is marked failed (its money never left the platform), a payout is
 * booked back for the next run.
 */
export async function applyTransfer(
  sql: Sql,
  transfer: { id: string; status: string; reason?: string | null },
): Promise<string> {
  const [move] = await sql<
    { payoutId: string; kind: string }[]
  >`select payout_id, kind from marketplace_adyen_moves where transfer_id = ${transfer.id}`;
  if (!move) return "not ours";
  if (["booked", "credited"].includes(transfer.status)) {
    await sql`update marketplace_adyen_moves set status = 'succeeded', updated_at = now() where transfer_id = ${transfer.id} and status = 'created'`;
    return "booked";
  }
  if (!["refused", "failed", "returned"].includes(transfer.status)) return transfer.status;
  const reason = `Adyen: ${transfer.status}${transfer.reason ? ` (${transfer.reason})` : ""}`.slice(0, 300);
  const rows =
    await sql`update marketplace_adyen_moves set status = 'failed', failed_reason = ${reason}, updated_at = now() where transfer_id = ${transfer.id} and status <> 'failed'`;
  if (rows.count > 0 && move.kind === "bank") await payoutFailedAtProvider(sql, move.payoutId, reason);
  return "failed";
}
