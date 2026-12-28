// Stripe Connect for organisations that sell: connected accounts, their status, fees and charges.
import type { MarketplacePayouts } from "@academy/contracts";
import type { StripeConfig } from "./stripe.js";
import { StripeError } from "./stripe.js";
import { unreadBody } from "../logging/ignored.js";

/**
 * Stripe Connect for the marketplace (ADR 0205), over plain HTTPS like the rest of
 * Academy's Stripe code. Stripe takes new connected accounts only through Accounts v2
 * (`/v2/core/accounts`, JSON); payments, transfers and login links stay on v1 and take the v2
 * account's id. An account is set up as merchant (takes payments) and recipient (takes transfers),
 * with the dashboard and the liability for losses the host chose; Stripe's hosted onboarding
 * collects identity, terms and bank account. Tested against Stripe's sandbox.
 */

/** The v2 API version; Express dashboards with Stripe bearing losses need Stripe's preview version. */
export const STRIPE_V2 = "2026-10-28.endive";
export const STRIPE_V2_PREVIEW = "2026-10-28.preview";

export interface ConnectedStatus {
  /** The account takes payments, can receive transfers, and Stripe pays it out. */
  charges: boolean;
  transfers: boolean;
  payouts: boolean;
  /** What Stripe still needs from the organisation. */
  due: number;
  dashboard: MarketplacePayouts["stripe"]["dashboard"];
  checkedAt: string;
}

type Obj = Record<string, any>;

async function v2(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  version = STRIPE_V2,
): Promise<Obj> {
  const res = await fetch(`${cfg.apiUrl}/v2/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${cfg.secretKey}`,
      "Stripe-Version": version,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const out = (await res.json().catch(unreadBody("payments.stripe-connect", {}))) as Obj;
  if (!res.ok) throw new StripeError(res.status, out.error?.message ?? `Stripe answered ${res.status}`);
  return out;
}

async function v1(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  path: string,
  form: Record<string, string>,
  idempotencyKey?: string,
): Promise<Obj> {
  const res = await fetch(`${cfg.apiUrl}/v1/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${cfg.secretKey}`,
      "content-type": "application/x-www-form-urlencoded",
      "Stripe-Version": "2024-06-20",
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
    },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const out = (await res.json().catch(unreadBody("payments.stripe-connect", {}))) as Obj;
  if (!res.ok) throw new StripeError(res.status, out.error?.message ?? `Stripe answered ${res.status}`);
  return out;
}

/** A connected account for an organisation, set up as the host chose (dashboard, who bears losses). */
export async function createConnectedAccount(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  input: {
    tenantId: string;
    name: string;
    email: string | null;
    country: string;
    dashboard: MarketplacePayouts["stripe"]["dashboard"];
    losses: MarketplacePayouts["stripe"]["losses"];
  },
): Promise<string> {
  const collector = input.losses === "stripe" ? "stripe" : "application";
  const account = await v2(
    cfg,
    "POST",
    "core/accounts",
    {
      display_name: input.name,
      ...(input.email ? { contact_email: input.email } : {}),
      metadata: { academy_tenant: input.tenantId },
      identity: { country: input.country.toLowerCase(), entity_type: "company" },
      configuration: {
        merchant: { capabilities: { card_payments: { requested: true } } },
        recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } },
      },
      dashboard: input.dashboard,
      defaults: { responsibilities: { fees_collector: collector, losses_collector: collector } },
    },
    input.dashboard === "express" && input.losses === "stripe" ? STRIPE_V2_PREVIEW : STRIPE_V2,
  );
  return String(account.id);
}

/** A link to Stripe's hosted onboarding; it works once and for a few minutes, so the refresh address makes a new one. */
export async function onboardingLink(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  accountId: string,
  urls: { returnUrl: string; refreshUrl: string },
): Promise<string> {
  const link = await v2(cfg, "POST", "core/account_links", {
    account: accountId,
    use_case: {
      type: "account_onboarding",
      account_onboarding: { return_url: urls.returnUrl, refresh_url: urls.refreshUrl },
    },
  });
  return String(link.url);
}

const active = (c: Obj | undefined) => c?.status === "active";

export async function accountStatus(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  accountId: string,
): Promise<ConnectedStatus> {
  const a = await v2(
    cfg,
    "GET",
    `core/accounts/${encodeURIComponent(accountId)}?include=configuration.merchant&include=configuration.recipient&include=requirements`,
  );
  const merchant = a.configuration?.merchant?.capabilities ?? {};
  const recipient = a.configuration?.recipient?.capabilities ?? {};
  return {
    charges: active(merchant.card_payments),
    transfers: active(recipient.stripe_balance?.stripe_transfers),
    payouts: active(merchant.stripe_balance?.payouts) || active(recipient.stripe_balance?.payouts),
    due: Array.isArray(a.requirements?.entries) ? a.requirements.entries.length : 0,
    dashboard: a.dashboard === "full" || a.dashboard === "none" ? a.dashboard : "express",
    checkedAt: new Date().toISOString(),
  };
}

/** A one-time link into the organisation's Express dashboard. */
export async function dashboardLink(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  accountId: string,
): Promise<string> {
  const link = await v1(cfg, `accounts/${encodeURIComponent(accountId)}/login_links`, {});
  return String(link.url);
}

/** Pays a payout into the organisation's connected account; once per payout (idempotency key). */
export async function transferPayout(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  p: { payoutId: string; accountId: string; amountCents: number; currency: string; statementNumber: string },
): Promise<string> {
  const t = await v1(
    cfg,
    "transfers",
    {
      amount: String(p.amountCents),
      currency: p.currency.toLowerCase(),
      destination: p.accountId,
      transfer_group: p.statementNumber,
      description: p.statementNumber,
      "metadata[academy_payout]": p.payoutId,
    },
    `payout-${p.payoutId}`,
  );
  return String(t.id);
}

/**
 * The platform's fee of a refunded charge (a direct or destination charge with agency): returned to
 * the organisation in proportion to what was refunded, unless the commission is kept (ADR
 * 0205). Stripe never returns it by itself. Returns what Stripe has returned of the
 * fee in all, so Academy books only that.
 */
export async function returnApplicationFee(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  feeId: string,
  p: { chargeCents: number; refundedCents: number; keep: boolean },
): Promise<number> {
  const res = await fetch(`${cfg.apiUrl}/v1/application_fees/${encodeURIComponent(feeId)}`, {
    headers: { authorization: `Bearer ${cfg.secretKey}`, "Stripe-Version": "2024-06-20" },
    signal: AbortSignal.timeout(20_000),
  });
  const fee = (await res.json().catch(unreadBody("payments.stripe-connect", {}))) as Obj;
  if (!res.ok) throw new StripeError(res.status, fee.error?.message ?? `Stripe answered ${res.status}`);
  const amount = Number(fee.amount ?? 0);
  const returned = Number(fee.amount_refunded ?? 0);
  if (p.keep || p.chargeCents <= 0) return returned;
  const target = Math.min(amount, Math.round((amount * Math.min(p.refundedCents, p.chargeCents)) / p.chargeCents));
  if (target <= returned) return returned;
  await v1(
    cfg,
    `application_fees/${encodeURIComponent(feeId)}/refunds`,
    { amount: String(target - returned) },
    `fee-refund-${feeId}-${target}`,
  );
  return target;
}

/**
 * Takes a destination charge's share back from the organisation's account (a dispute it bears,
 * ADR 0205): reverses up to `amountCents` of the transfer Stripe made with the charge.
 */
export async function reverseChargeTransfer(
  cfg: Pick<StripeConfig, "secretKey" | "apiUrl">,
  chargeId: string,
  amountCents: number,
  idempotencyKey: string,
): Promise<string> {
  const res = await fetch(`${cfg.apiUrl}/v1/charges/${encodeURIComponent(chargeId)}`, {
    headers: { authorization: `Bearer ${cfg.secretKey}`, "Stripe-Version": "2024-06-20" },
    signal: AbortSignal.timeout(20_000),
  });
  const charge = (await res.json().catch(unreadBody("payments.stripe-connect", {}))) as Obj;
  if (!res.ok) throw new StripeError(res.status, charge.error?.message ?? `Stripe answered ${res.status}`);
  const transfer = typeof charge.transfer === "string" ? charge.transfer : charge.transfer?.id;
  if (!transfer) throw new StripeError(409, "the charge has no transfer to reverse");
  const reversal = await v1(
    cfg,
    `transfers/${encodeURIComponent(transfer)}/reversals`,
    { amount: String(amountCents) },
    idempotencyKey,
  );
  return String(reversal.id);
}
