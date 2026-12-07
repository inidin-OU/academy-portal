/**
 * The marketplace's money through Mangopay (ADR 0205). Every buyer pays into a wallet of
 * their own; the money of an order stays there until a payout run moves it: the organisation's
 * share into the organisation's wallet, the rest (the platform's commission and, with resale, the
 * tax) as fees into the platform's fees wallet, which Mangopay pays out to the platform. The run
 * then wires the organisation's wallet to its bank account. Both sale models go this way; only the
 * share differs. Mangopay keeps no idempotency keys and lets the platform read an organisation's
 * wallet only after the organisation authenticated, so Academy keeps its own record of every
 * movement (`marketplace_mangopay_moves`) and works out from it what is where.
 */
import type { MangopayAccountStatus, MangopayStep } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { recordDispute, recordDisputeWon } from "./marketplace-balances.js";
import { payoutFailedAtProvider } from "./marketplace-runs.js";
import {
  createPayer,
  createPayout,
  createTransfer,
  createWallet,
  getIdvSession,
  getPayout,
  getRecipient,
  getUser,
  settlementTransfer,
  type MangopayConfig,
  type MangopayDispute,
} from "./mangopay.js";

/** The organisation's account at Mangopay as Academy keeps it: user, wallet, recipient, status. */
export interface MangopayOrganisation {
  userId: string;
  walletId: string | null;
  recipientId: string | null;
  status: MangopayAccountStatus | null;
}

/** The organisation's Mangopay account, or null where it has none. */
export async function mangopayOrganisation(sql: Sql, tenantId: string): Promise<MangopayOrganisation | null> {
  const [r] = await sql<
    {
      userId: string | null;
      walletId: string | null;
      recipientId: string | null;
      status: MangopayAccountStatus | null;
    }[]
  >`
    select mangopay_user_id as user_id, mangopay_wallet_id as wallet_id, mangopay_recipient_id as recipient_id, mangopay_status as status
    from organisation_payments where tenant_id = ${tenantId}`;
  return r?.userId ? { userId: r.userId, walletId: r.walletId, recipientId: r.recipientId, status: r.status } : null;
}

/** Verified at Mangopay: the organisation can be named as a payment's beneficiary and receive transfers. */
export const verified = (s: MangopayAccountStatus | null | undefined) =>
  s?.userStatus === "ACTIVE" && s.kycLevel === "REGULAR";
/** Verified and with an active payout recipient: its wallet can be wired to its bank account. */
export const payable = (s: MangopayAccountStatus | null | undefined) => verified(s) && s?.recipient === "ACTIVE";

/** What the organisation does next at Mangopay; null once it can be paid out. */
export function nextStep(org: MangopayOrganisation | null): MangopayStep | null {
  if (!org) return "connect";
  const s = org.status;
  if (s?.userStatus === "PENDING_USER_ACTION") return "authenticate";
  if (s?.kycLevel !== "REGULAR") return "verify";
  if (s.recipient !== "ACTIVE") return "recipient";
  return null;
}

/** Reads the organisation's state at Mangopay again: its user, the last verification, its recipient. */
export async function refreshStatus(
  sql: Sql,
  cfg: MangopayConfig,
  tenantId: string,
): Promise<MangopayAccountStatus | null> {
  const org = await mangopayOrganisation(sql, tenantId);
  if (!org) return null;
  const user = await getUser(cfg, org.userId);
  const before = org.status;
  const verification = before?.verificationId
    ? await getIdvSession(cfg, before.verificationId).then(
        (v) => v.status,
        () => before.verification,
      )
    : (before?.verification ?? null);
  const recipient = org.recipientId
    ? await getRecipient(cfg, org.recipientId).then(
        (r) => r.status,
        () => before?.recipient ?? null,
      )
    : null;
  const status: MangopayAccountStatus = {
    userStatus: user.userStatus,
    kycLevel: user.kycLevel,
    verification,
    verificationId: before?.verificationId ?? null,
    recipient,
    checkedAt: new Date().toISOString(),
  };
  await sql`update organisation_payments set mangopay_status = ${sql.json(status as never)} where tenant_id = ${tenantId}`;
  return status;
}

/** The organisation that a Mangopay user is (for webhooks about users, verifications and recipients). */
export async function tenantOfUser(sql: Sql, userId: string): Promise<string | null> {
  const [r] = await sql<
    { tenantId: string }[]
  >`select tenant_id from organisation_payments where mangopay_user_id = ${userId}`;
  return r?.tenantId ?? null;
}

/** The buyer as Mangopay's payer and their wallet in the order's currency: made on their first purchase. */
export async function payerOf(
  sql: Sql,
  cfg: MangopayConfig,
  buyer: { id: string; email: string; name: string | null },
  currency: string,
): Promise<{ payerId: string; walletId: string }> {
  const cur = currency.toUpperCase();
  const [hit] = await sql<
    { payerId: string; walletId: string }[]
  >`select payer_id, wallet_id from mangopay_payers where user_id = ${buyer.id} and currency = ${cur}`;
  if (hit) return hit;
  // A payer of another currency is the same person: only a wallet is added.
  const [other] = await sql<
    { payerId: string }[]
  >`select payer_id from mangopay_payers where user_id = ${buyer.id} limit 1`;
  const words = (buyer.name ?? "").trim().split(/\s+/).filter(Boolean);
  const local = buyer.email.split("@")[0] || "Buyer";
  const payerId =
    other?.payerId ??
    (await createPayer(cfg, {
      firstName: words.length > 1 ? words.slice(0, -1).join(" ") : (words[0] ?? local),
      lastName: words.length > 1 ? words.at(-1)! : local,
      email: buyer.email,
      tag: `academy-user:${buyer.id}`,
    }));
  const walletId = await createWallet(cfg, {
    ownerId: payerId,
    currency: cur,
    description: "Academy purchases",
    tag: `academy-user:${buyer.id}`,
  });
  await sql`insert into mangopay_payers (user_id, currency, payer_id, wallet_id) values (${buyer.id}, ${cur}, ${payerId}, ${walletId}) on conflict do nothing`;
  const [row] = await sql<
    { payerId: string; walletId: string }[]
  >`select payer_id, wallet_id from mangopay_payers where user_id = ${buyer.id} and currency = ${cur}`;
  return row!;
}

interface Movable {
  orderId: string;
  payerId: string;
  walletId: string;
  shareLeft: number;
  walletLeft: number;
}

/**
 * The orders of a payout whose money is still in the buyer's wallet: per order the share not yet
 * moved (its sale less refunds and chargebacks booked, less what was moved before) and what is
 * left of its payment in the buyer's wallet (paid less refunds, earlier moves and settlements).
 * An order with an open chargeback waits until it is closed.
 */
const movable = (sql: Sql, payoutId: string) => sql<Movable[]>`
  select o.id as order_id, o.mangopay_payer_id as payer_id, o.mangopay_wallet_id as wallet_id,
    ((select coalesce(sum(e.share_cents), 0) from marketplace_entries e where e.order_id = o.id and e.kind in ('sale', 'refund', 'dispute', 'dispute_won'))
      - (select coalesce(sum(m.share_cents), 0) from marketplace_mangopay_moves m where m.order_id = o.id and m.kind = 'transfer' and m.status <> 'failed'))::int as share_left,
    (o.amount_cents
      - (select coalesce(-sum(e.gross_cents), 0) from marketplace_entries e where e.order_id = o.id and e.kind = 'refund')
      - (select coalesce(sum(m.debited_cents), 0) from marketplace_mangopay_moves m where m.order_id = o.id and m.kind in ('transfer', 'settlement') and m.status <> 'failed'))::int as wallet_left
  from orders o
  where o.id in (select order_id from marketplace_entries where payout_id = ${payoutId} and order_id is not null)
    and o.payment_provider = 'mangopay' and o.mangopay_payin_id is not null and o.paid_at is not null
    and not exists (select 1 from marketplace_mangopay_disputes d where d.order_id = o.id and d.status <> 'CLOSED')
  order by o.paid_at`;

/** What sits in the organisation's wallet from earlier runs and wasn't wired yet (a bank wire that failed). */
async function carried(sql: Sql, tenantId: string): Promise<number> {
  const [r] = await sql<{ cents: number }[]>`
    select (coalesce(sum(share_cents) filter (where kind = 'transfer'), 0) - coalesce(sum(share_cents) filter (where kind = 'payout'), 0))::int as cents
    from marketplace_mangopay_moves where tenant_id = ${tenantId} and status <> 'failed'`;
  return Math.max(0, r?.cents ?? 0);
}

/** The payout a run pays through Mangopay, as `payMangopay` takes it. */
type MangopayPayout = {
  payoutId: string;
  tenantId: string;
  amountCents: number;
  currency: string;
  statementNumber: string;
};

/**
 * Moves one order's money from the buyer's wallet: its share to the organisation's wallet, the rest as the
 * platform's fees, and records the move. Returns the share now in the organisation's wallet (0 where nothing
 * was left, the transfer couldn't be made, or Mangopay didn't complete it).
 */
async function moveOrder(
  sql: Sql,
  cfg: MangopayConfig,
  p: MangopayPayout,
  toWallet: string,
  o: Movable,
): Promise<number> {
  const share = Math.min(o.shareLeft, o.walletLeft);
  if (share <= 0 || o.walletLeft <= 0) return 0;
  const fees = o.walletLeft - share;
  const t = await createTransfer(cfg, {
    authorId: o.payerId,
    fromWallet: o.walletId,
    toWallet,
    debitedCents: o.walletLeft,
    feesCents: fees,
    currency: p.currency,
    tag: `academy-payout:${p.payoutId}:${o.orderId}`,
  }).catch((err: unknown) => ({
    id: null,
    status: "FAILED",
    resultCode: null,
    message: err instanceof Error ? err.message : String(err),
  }));
  if (!t.id) return 0;
  const ok = t.status === "SUCCEEDED";
  await sql`insert into marketplace_mangopay_moves (payout_id, tenant_id, order_id, kind, mangopay_id, debited_cents, fees_cents, share_cents, status, failed_reason)
    values (${p.payoutId}, ${p.tenantId}, ${o.orderId}, 'transfer', ${t.id}, ${o.walletLeft}, ${fees}, ${share}, ${ok ? "succeeded" : t.status === "FAILED" ? "failed" : "created"},
            ${ok ? null : (t.message ?? t.resultCode ?? null)})
    on conflict (mangopay_id) do nothing`;
  return ok ? share : 0;
}

/**
 * Pays a released payout through Mangopay: each order's money moved from the buyer's wallet (the
 * share to the organisation, the rest as the platform's fees), then the organisation's wallet
 * wired to its bank account. A movement that fails leaves that order for the next run; a run that
 * could pay only part says so (the rest is booked back).
 */
export async function payMangopay(
  sql: Sql,
  cfg: MangopayConfig,
  p: MangopayPayout,
): Promise<{ ref: string; paidCents: number }> {
  const org = await mangopayOrganisation(sql, p.tenantId);
  if (!org?.walletId || !org.recipientId || !payable(org.status))
    throw new Error("the organisation's Mangopay account can't be paid out yet");
  let available = await carried(sql, p.tenantId);
  for (const o of await movable(sql, p.payoutId)) {
    if (available >= p.amountCents) break;
    available += await moveOrder(sql, cfg, p, org.walletId, o);
  }
  const amount = Math.min(p.amountCents, available);
  if (amount <= 0) throw new Error("no money of this organisation's sales left in the buyers' wallets to pay out");
  const wire = await createPayout(cfg, {
    authorId: org.userId,
    walletId: org.walletId,
    recipientId: org.recipientId,
    amountCents: amount,
    currency: p.currency,
    reference: p.statementNumber.replace(/^MP-\d{4}-/, "MP"),
    tag: `academy-payout:${p.payoutId}`,
  });
  const failed = wire.status === "FAILED";
  await sql`insert into marketplace_mangopay_moves (payout_id, tenant_id, kind, mangopay_id, debited_cents, share_cents, status, failed_reason)
    values (${p.payoutId}, ${p.tenantId}, 'payout', ${wire.id}, ${amount}, ${amount}, ${failed ? "failed" : wire.status === "SUCCEEDED" ? "succeeded" : "created"}, ${failed ? (wire.message ?? wire.resultCode) : null})`;
  // What was moved stays in the organisation's wallet for the next run.
  if (failed) throw new Error(`Mangopay refused the bank wire: ${wire.message ?? wire.resultCode ?? "failed"}`);
  return { ref: wire.id, paidCents: amount };
}

/**
 * A bank wire's outcome, read back from Mangopay: failed (or returned by the bank), the payout is
 * booked back and the money waits in the organisation's wallet for the next run.
 */
export async function applyWire(sql: Sql, cfg: MangopayConfig, wireId: string, returned = false): Promise<string> {
  const [move] = await sql<
    { payoutId: string; status: string }[]
  >`select payout_id, status from marketplace_mangopay_moves where mangopay_id = ${wireId} and kind = 'payout'`;
  if (!move) return "unknown payout";
  const wire = returned ? { Status: "FAILED", ResultMessage: "returned by the bank" } : await getPayout(cfg, wireId);
  if (wire.Status === "SUCCEEDED") {
    await sql`update marketplace_mangopay_moves set status = 'succeeded', updated_at = now() where mangopay_id = ${wireId} and status = 'created'`;
    return "paid";
  }
  if (wire.Status !== "FAILED") return String(wire.Status ?? "pending").toLowerCase();
  const reason = String(wire.ResultMessage ?? wire.ResultCode ?? "the bank wire failed").slice(0, 300);
  const rows =
    await sql`update marketplace_mangopay_moves set status = 'failed', failed_reason = ${reason}, updated_at = now() where mangopay_id = ${wireId} and status <> 'failed'`;
  if (rows.count > 0) await payoutFailedAtProvider(sql, move.payoutId, reason);
  return "failed";
}

/**
 * A chargeback on a Mangopay pay-in. Mangopay takes the money from the platform's repudiation
 * wallet; Academy books it like any dispute, and a lost one is made good from the buyer's wallet
 * while the order's money is still there (otherwise the platform settles it in Mangopay's dashboard).
 * A request for documents only (retrieval) moves no money.
 */
export async function applyDispute(
  sql: Sql,
  cfg: MangopayConfig,
  orderId: string,
  d: MangopayDispute,
): Promise<string> {
  if (d.type === "RETRIEVAL") return "retrieval";
  await sql`insert into marketplace_mangopay_disputes (dispute_id, order_id, repudiation_id, amount_cents, status, result)
    values (${d.id}, ${orderId}, ${d.repudiationId}, ${d.amountCents}, ${d.status}, ${d.result})
    on conflict (dispute_id) do update set repudiation_id = coalesce(excluded.repudiation_id, marketplace_mangopay_disputes.repudiation_id),
      amount_cents = excluded.amount_cents, status = excluded.status, result = excluded.result, updated_at = now()`;
  const booked = await recordDispute(sql, orderId, { id: d.id, amountCents: d.amountCents, feeCents: 0 }, false);
  if (d.status !== "CLOSED") return `chargeback: ${booked}`;
  if (d.result === "WON") {
    await recordDisputeWon(sql, d.id, false);
    return "chargeback: won";
  }
  const [row] = await sql<{ settlementId: string | null; payerId: string; walletLeft: number; currency: string }[]>`
    select d.settlement_id, o.mangopay_payer_id as payer_id, o.currency,
      (o.amount_cents - (select coalesce(-sum(e.gross_cents), 0) from marketplace_entries e where e.order_id = o.id and e.kind = 'refund')
        - (select coalesce(sum(m.debited_cents), 0) from marketplace_mangopay_moves m where m.order_id = o.id and m.kind in ('transfer', 'settlement') and m.status <> 'failed'))::int as wallet_left
    from marketplace_mangopay_disputes d join orders o on o.id = d.order_id where d.dispute_id = ${d.id}`;
  if (!row || row.settlementId || !d.repudiationId || row.walletLeft < d.amountCents) return "chargeback: lost";
  const s = await settlementTransfer(cfg, d.repudiationId, {
    authorId: row.payerId,
    amountCents: d.amountCents,
    currency: row.currency,
    tag: `academy-dispute:${d.id}`,
  });
  const [o] = await sql<{ tenantId: string }[]>`select tenant_id from orders where id = ${orderId}`;
  await sql`insert into marketplace_mangopay_moves (tenant_id, order_id, kind, mangopay_id, debited_cents, share_cents, status, failed_reason)
    values (${o!.tenantId}, ${orderId}, 'settlement', ${s.id}, ${d.amountCents}, 0, ${s.status === "FAILED" ? "failed" : "succeeded"}, ${s.status === "FAILED" ? s.message : null})
    on conflict (mangopay_id) do nothing`;
  if (s.status !== "FAILED")
    await sql`update marketplace_mangopay_disputes set settlement_id = ${s.id} where dispute_id = ${d.id}`;
  return "chargeback: lost, settled";
}
