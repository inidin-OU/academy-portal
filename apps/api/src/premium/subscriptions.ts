/** Pro for learners as a subscription in the platform's Stripe: buying it, reading it back and its webhook. */
import { recordAcceptance } from "../legal/acceptances.js";
import type {
  PremiumInterval,
  PremiumSubscriptionStatus,
  PremiumSubscriptionView,
  SubscriptionVoucher,
} from "@academy/contracts";
import type { Config } from "../config.js";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { offerStripe, providerId } from "../payments/offers-stripe.js";
import { fetchAccount, StripeError, type StripeConfig, type StripeEvent } from "../payments/stripe.js";
import type { Locale } from "@academy/contracts";
import type { Mailer } from "../mail/mailer.js";
import { platformCoupon, platformVoucherFor, recordRedemption } from "../payments/platform-vouchers.js";
import { checkoutNotice, trialEndFor } from "./texts.js";
import { notify } from "./notify.js";
import { httpsUrl, portalUrl, readSession, syncSubscription, type Synced } from "./stripe-sync.js";
import { failedWith, warnIgnored } from "../logging/ignored.js";

/**
 * Premium subscriptions in the platform's Stripe account (ADR 0089, 0092): hosted Checkout in subscription
 * mode, a trial once per account, cancelling at the end of the paid period, a yearly plan that runs
 * one year and then continues monthly (a Stripe subscription schedule), withdrawal within 14 days
 * with a refund, and Stripe's portal for invoices and the card. Every state comes from reading Stripe back under a
 * pinned API version; webhook bodies only say which subscription to read.
 */
export interface PremiumDeps {
  sql: Sql;
  config: Config;
  mailer?: Mailer;
}

export interface PremiumRow {
  id: string;
  /** The person's zone when they subscribed (migration 0543): the dates of its mails are named there. */
  customerTimeZone: string;
  accountId: string | null;
  interval: PremiumInterval;
  amountCents: number;
  currency: string;
  trial: boolean;
  stripeAccount: string | null;
  stripeLive: boolean;
  checkoutRequest: Record<string, unknown>;
  checkoutId: string | null;
  checkoutUrl: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  status: PremiumSubscriptionStatus;
  subscriptionStatus: string | null;
  cancelAtPeriodEnd: boolean;
  periodEnd: Date | null;
  trialEnd: Date | null;
  termsUrl: string;
  termsAcceptedAt: Date;
  createdAt: Date;
  syncedAt: Date;
  thenMonthCents: number | null;
  scheduleId: string | null;
  startedAt: Date | null;
  confirmedAt: Date | null;
  trialRemindedAt: Date | null;
  yearRemindedAt: Date | null;
}
export interface PremiumSettingsRow {
  monthCents: number;
  yearCents: number | null;
  currency: string;
  trialDays: number;
  termsUrl: string | null;
  updatedAt: Date;
}

export const LIVE: PremiumSubscriptionStatus[] = ["trialing", "active", "past_due"];
/** Days to withdraw from the contract (consumers), counted from its start. */
export const WITHDRAWAL_DAYS = 14;
const encoded = encodeURIComponent;

/** The platform's Stripe (STRIPE_* settings), or null while none is connected. */
export const platformStripe = (config: Config): StripeConfig | null => config.stripe ?? null;

/** The Termly sales terms (ADR 0094) stand in for a terms address the team didn't enter. */
export const termlyTerms = async (sql: Sql | Tx) =>
  (await sql`select 1 from legal_documents where key = 'sales'`).length > 0;
export async function premiumSettings(sql: Sql | Tx, config?: Config): Promise<PremiumSettingsRow> {
  const s = (await sql<PremiumSettingsRow[]>`select * from premium_settings`)[0]!;
  if (!s.termsUrl && config && (await termlyTerms(sql))) s.termsUrl = `${config.webUrl}/legal/sales`;
  return s;
}

export function subscriptionView(r: PremiumRow, voucher: SubscriptionVoucher | null = null): PremiumSubscriptionView {
  return {
    voucher,
    interval: r.interval,
    amountCents: r.amountCents,
    currency: r.currency,
    status: r.status,
    periodEnd: r.periodEnd?.toISOString() ?? null,
    trialEnd: r.trialEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: r.cancelAtPeriodEnd,
    thenMonthCents: r.thenMonthCents,
    withdrawableUntil:
      r.startedAt && ["trialing", "active", "past_due"].includes(r.status)
        ? new Date(r.startedAt.getTime() + WITHDRAWAL_DAYS * 86400_000).toISOString()
        : null,
  };
}

/** The account's newest subscription that still matters (live, or still being bought). */
export async function currentSubscription(sql: Sql | Tx, accountId: string): Promise<PremiumRow | null> {
  const [r] = await sql<PremiumRow[]>`select * from premium_subscriptions where account_id = ${accountId}
    and status in ('pending', 'trialing', 'active', 'past_due') order by created_at desc limit 1`;
  return r ?? null;
}

/** The words at Stripe's pay button for a new subscription (§ 312j BGB), its trial in the person's zone. */
function noticeOf(row: PremiumRow, locale: Locale, trialEnd: number | null, webUrl: string): string {
  const { interval, amountCents, currency, thenMonthCents, customerTimeZone: zone, termsUrl } = row;
  const plan = { interval, amountCents, currency, thenMonthCents, zone };
  return checkoutNotice(locale, { ...plan, trialEnd: trialEnd ? new Date(trialEnd * 1000) : null }, termsUrl, webUrl);
}

/** A trial once per account: never again after any subscription got as far as Stripe. */
export async function trialAvailable(sql: Sql | Tx, accountId: string): Promise<boolean> {
  const [r] =
    await sql`select 1 from premium_subscriptions where account_id = ${accountId} and subscription_id is not null limit 1`;
  return !r;
}

let accountCache: { key: string; id: string | null } | null = null;
async function stripeAccountId(cfg: StripeConfig): Promise<string | null> {
  if (accountCache?.key === cfg.secretKey) return accountCache.id;
  const id = (await fetchAccount(cfg.apiUrl, cfg.secretKey).catch(() => ({ id: null }))).id;
  accountCache = { key: cfg.secretKey, id };
  return id;
}

/** An open Checkout of the same choice, less than an hour old, to reuse; else null. */
function reusableCheckout(existing: PremiumRow | null, interval: PremiumInterval, amount: number): string | null {
  if (
    existing?.checkoutUrl &&
    existing.interval === interval &&
    existing.amountCents === amount &&
    Date.now() - existing.createdAt.getTime() < 50 * 60_000
  )
    return existing.checkoutUrl;
  return null;
}

/** Any other open Checkout is closed first, so nobody ends up with two subscriptions. */
async function closeOpenCheckout(
  deps: PremiumDeps,
  cfg: StripeConfig,
  existing: PremiumRow | null,
  accountId: string,
): Promise<void> {
  if (existing?.checkoutId) {
    await offerStripe(
      cfg,
      "POST",
      `checkout/sessions/${encoded(existing.checkoutId)}/expire`,
      {},
      `expire-premium-${existing.id}`,
    ).catch(
      failedWith(
        "premium.checkout-expire",
        "the open Pro Checkout couldn't be ended at Stripe: it can still be paid until it runs out",
        null,
        { fields: { premium: existing.id } },
      ),
    );
    await refresh(deps, existing.id).catch(
      warnIgnored(
        "premium.refresh",
        "the Pro subscription couldn't be synced with Stripe: it is marked for the next sync",
        null,
      ),
    );
    const still = await currentSubscription(deps.sql, accountId);
    if (still && still.status !== "pending") throw new HttpError(409, "premium_subscribed", "you already have Pro");
  }
}

/** What a Premium Checkout is made of, for its request to Stripe. */
interface CheckoutParts {
  settings: PremiumSettingsRow;
  amount: number;
  interval: PremiumInterval;
  email: string;
  rowId: string;
  metadata: Record<string, string>;
  trialEnd: number | null;
  locale: Locale;
  notice: string;
  voucher: Awaited<ReturnType<typeof platformVoucherFor>> | null;
}

/** The Checkout Session's request: stored with the row first, then sent under an idempotency key. */
async function checkoutRequest(deps: PremiumDeps, cfg: StripeConfig, c: CheckoutParts) {
  const { settings, amount, interval, metadata, trialEnd, locale, notice, voucher } = c;
  return {
    mode: "subscription",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: settings.currency,
          unit_amount: amount,
          recurring: { interval },
          product_data: { name: "Academy Pro" },
          ...(cfg.automaticTax ? { tax_behavior: "inclusive" } : {}),
        },
      },
    ],
    customer_email: c.email,
    client_reference_id: c.rowId,
    success_url: `${deps.config.webUrl}/premium?checkout=done`,
    cancel_url: `${deps.config.webUrl}/premium`,
    metadata,
    subscription_data: {
      metadata,
      ...(trialEnd
        ? { trial_end: trialEnd, trial_settings: { end_behavior: { missing_payment_method: "cancel" } } }
        : {}),
    },
    submit_type: "subscribe",
    // § 312j BGB: price per period, term and cancelling right at Stripe's pay button.
    custom_text: { submit: { message: notice } },
    payment_method_collection: "always",
    billing_address_collection: "required",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    locale,
    ...(cfg.automaticTax ? { automatic_tax: { enabled: true } } : {}),
    ...(voucher ? { discounts: [{ coupon: await platformCoupon(deps.sql, cfg, voucher.voucher) }] } : {}),
  };
}

/** Records the purchase and its Checkout request first; the session itself is made under an idempotency key. */
export async function startCheckout(
  deps: PremiumDeps,
  account: { id: string; email: string; locale: string | null },
  interval: PremiumInterval,
  voucherCode?: string,
): Promise<string> {
  const cfg = platformStripe(deps.config);
  const settings = await premiumSettings(deps.sql, deps.config);
  const amount = interval === "month" ? settings.monthCents : settings.yearCents;
  if (!cfg || !settings.termsUrl || !amount)
    throw new HttpError(409, "premium_unavailable", "Pro can't be bought at the moment");
  const existing = await currentSubscription(deps.sql, account.id);
  if (existing && existing.status !== "pending") throw new HttpError(409, "premium_subscribed", "you already have Pro");
  // A platform voucher (ADR 0222) is checked before anything is opened.
  const voucher = voucherCode
    ? await platformVoucherFor(deps.sql, voucherCode, {
        kind: "premium",
        amountCents: amount,
        currency: settings.currency,
        customer: { accountId: account.id, tenantId: null },
      })
    : null;
  // An open Checkout of the same choice, less than an hour old, is reused.
  const reuse = voucher ? null : reusableCheckout(existing, interval, amount);
  if (reuse) return reuse;
  await closeOpenCheckout(deps, cfg, existing, account.id);
  const trial = settings.trialDays > 0 && (await trialAvailable(deps.sql, account.id));
  const stripeAccount = await stripeAccountId(cfg);
  const live = /^(sk|rk)_live_/.test(cfg.secretKey);
  // The yearly plan promises today's monthly price for the months after its first year.
  const thenMonth = interval === "year" ? settings.monthCents : null;
  const [row] = await deps.sql<
    PremiumRow[]
  >`insert into premium_subscriptions (account_id, interval, amount_cents, currency, trial, stripe_account, stripe_live, terms_url, terms_accepted_at, then_month_cents)
    values (${account.id}, ${interval}, ${amount}, ${settings.currency}, ${trial}, ${stripeAccount}, ${live}, ${settings.termsUrl}, now(), ${thenMonth}) returning *`;
  // Which versions of the texts applied (ADR 0286): the platform's terms, terms of sale and withdrawal information.
  await recordAcceptance(deps.sql, {
    accountId: account.id,
    kind: "premium",
    refId: row!.id,
    title: "Academy Pro",
    seller: null,
    locale: account.locale,
    webUrl: deps.config.webUrl,
  });
  const metadata = { academy_premium: row!.id, account_id: account.id };
  // The trial ends at the end of the day after the 14-day withdrawal period, a day of the person in the zone kept
  // with the subscription (F7, migration 0543), so the first charge lands after it.
  const trialEnd = trial ? trialEndFor(settings.trialDays, row!.customerTimeZone) : null;
  const locale = (account.locale ?? "de") as Locale;
  const notice = noticeOf(row!, locale, trialEnd, deps.config.webUrl);
  const request = await checkoutRequest(deps, cfg, {
    settings,
    amount,
    interval,
    email: account.email,
    rowId: row!.id,
    metadata,
    trialEnd,
    locale,
    notice,
    voucher,
  });
  if (voucher)
    await recordRedemption(deps.sql, {
      voucherId: voucher.voucher.id,
      kind: "premium",
      targetId: row!.id,
      customer: { accountId: account.id, tenantId: null },
      way: "checkout",
      discountCents: voucher.discountCents,
    });
  await deps.sql`update premium_subscriptions set checkout_request = ${deps.sql.json(request as never)} where id = ${row!.id}`;
  const session = await offerStripe(cfg, "POST", "checkout/sessions", request, `premium-${row!.id}`);
  const url = httpsUrl(session.url);
  if (!url) throw new StripeError(502, "missing Checkout URL");
  await deps.sql`update premium_subscriptions set checkout_id = ${String(session.id)}, checkout_url = ${url} where id = ${row!.id}`;
  return url;
}

/**
 * The row's Checkout Session id, the session made now when it never was (or its answer was lost) with the same key
 * and body; null when there is none to make (the account is gone or nothing was stored), and the row has expired.
 */
async function ensureCheckout(tx: Tx, cfg: StripeConfig, p: PremiumRow, erasing: boolean): Promise<string | null> {
  if (!p.checkoutId) {
    // The session was never made (or its answer lost): make it now with the same key and body, or give up when the
    // account is gone.
    if (erasing || !Object.keys(p.checkoutRequest).length) {
      await tx`update premium_subscriptions set status = 'expired', synced_at = now(), sync_error = false where id = ${p.id}`;
      return null;
    }
    const s = await offerStripe(cfg, "POST", "checkout/sessions", p.checkoutRequest, `premium-${p.id}`);
    p.checkoutId = String(s.id);
    p.checkoutUrl = httpsUrl(s.url);
  }
  return p.checkoutId;
}

/** Reads Stripe back (row locked) and stores what it says; optionally cancels, resumes or opens the portal. */
export async function reconcile(
  tx: Tx,
  p: PremiumRow,
  deps: PremiumDeps,
  opts: { cancel?: boolean; resume?: boolean; portal?: boolean; withdraw?: boolean } = {},
): Promise<{ url: string | null; refundedCents?: number }> {
  const cfg = platformStripe(deps.config);
  if (!cfg) throw new HttpError(409, "premium_unavailable", "the platform's Stripe account isn't connected");
  const stripeAccount = p.stripeAccount ? await stripeAccountId(cfg) : null;
  if (stripeAccount && stripeAccount !== p.stripeAccount) throw new StripeError(409, "Stripe account changed");
  const erasing = p.accountId === null;
  const checkoutId = await ensureCheckout(tx, cfg, p, erasing);
  if (!checkoutId) return { url: null };
  const session = await readSession(cfg, p, checkoutId, erasing || !!opts.withdraw);
  const subId = providerId(session.subscription);
  if (p.subscriptionId && subId !== p.subscriptionId) throw new StripeError(502, "subscription binding mismatch");
  const st: Synced = {
    status: session.status === "expired" ? "expired" : "pending",
    subStatus: null,
    cancelAtPeriodEnd: false,
    periodEnd: null,
    trialEnd: null,
    startedAt: p.startedAt,
    interval: p.interval,
    amount: p.amountCents,
    thenMonth: p.thenMonthCents,
    scheduleId: p.scheduleId,
    refundedCents: 0,
  };
  if (subId) await syncSubscription({ cfg, p, subId, session, erasing, opts }, st);
  if (erasing && st.status !== "expired") st.status = "ended";
  if (opts.withdraw && !subId) st.status = "withdrawn";
  await tx`update premium_subscriptions set status = ${st.status}, subscription_status = ${st.subStatus}, subscription_id = ${subId},
    interval = ${st.interval}, amount_cents = ${st.amount}, then_month_cents = ${st.thenMonth}, schedule_id = ${st.scheduleId}, started_at = ${st.startedAt},
    customer_id = ${providerId(session.customer)}, checkout_id = ${p.checkoutId}, checkout_url = ${session.status === "open" ? p.checkoutUrl : null},
    cancel_at_period_end = ${st.cancelAtPeriodEnd}, period_end = ${st.periodEnd}, trial_end = ${st.trialEnd},
    checkout_request = case when ${session.status !== "open"} then '{}'::jsonb else checkout_request end,
    synced_at = now(), sync_error = false where id = ${p.id}`;
  if (opts.portal && !erasing) return { url: await portalUrl(cfg, p, session, deps.config.webUrl) };
  return { url: session.status === "open" ? p.checkoutUrl : null, refundedCents: st.refundedCents };
}

/** Syncs one Pro subscription with Stripe under its row lock; a failed sync marks the row and is passed on. */
export async function refresh(deps: PremiumDeps, id: string, opts: Parameters<typeof reconcile>[3] = {}) {
  try {
    const result = await deps.sql.begin(async (tx) => {
      const [p] = await tx<PremiumRow[]>`select * from premium_subscriptions where id = ${id} for update`;
      return p ? reconcile(tx, p, deps, opts) : null;
    });
    await notify(deps, id).catch(
      warnIgnored("premium.notice", "the notice about a Pro subscription's change couldn't be sent", null),
    );
    return result;
  } catch (err) {
    await deps.sql`update premium_subscriptions set sync_error = true, synced_at = now() where id = ${id}`;
    throw err;
  }
}

/** The platform account's webhook: an event about one of our Checkouts or subscriptions makes us read it back. */
export async function applyPremiumEvent(
  deps: PremiumDeps,
  event: StripeEvent,
  scope: { tenantId: string } | "server",
): Promise<string | null> {
  if (scope !== "server") return null;
  const obj = event.data.object;
  const id = providerId(obj);
  const parent = obj.parent as { subscription_details?: { subscription?: unknown } } | undefined;
  const sub = event.type.startsWith("customer.subscription.")
    ? id
    : event.type.startsWith("invoice.")
      ? (providerId(obj.subscription) ?? providerId(parent?.subscription_details?.subscription))
      : null;
  const checkout = event.type.startsWith("checkout.session.") ? id : null;
  if (!sub && !checkout) return null;
  const [p] = await deps.sql<
    { id: string }[]
  >`select id from premium_subscriptions where (${checkout}::text is not null and checkout_id = ${checkout})
    or (${sub}::text is not null and subscription_id = ${sub}) limit 1`;
  if (!p) {
    // A Checkout of ours whose answer we never stored: found by its metadata, then read back.
    const meta = (obj.metadata ?? {}) as { academy_premium?: unknown };
    if (checkout && typeof meta.academy_premium === "string" && /^[0-9a-f-]{36}$/.test(meta.academy_premium)) {
      const [q] = await deps.sql<
        { id: string }[]
      >`select id from premium_subscriptions where id = ${meta.academy_premium} and checkout_id is null`;
      if (q) {
        await deps.sql`update premium_subscriptions set checkout_id = ${checkout} where id = ${q.id}`;
        await refresh(deps, q.id);
        return "premium reconciled";
      }
    }
    return null;
  }
  await refresh(deps, p.id);
  return "premium reconciled";
}

/** Every few minutes: what Stripe changed without telling us (renewals, failed payments, ends), and deleted accounts' subscriptions. */
export async function sweepPremium(deps: PremiumDeps, log: { error(obj: unknown, msg: string): void }) {
  if (!platformStripe(deps.config)) return;
  const due = await deps.sql<{ id: string }[]>`select id from premium_subscriptions
    where (status in ('pending', 'trialing', 'active', 'past_due') and synced_at < now() - interval '10 minutes')
       or (account_id is null and status not in ('ended', 'expired'))
    order by (account_id is null) desc, synced_at limit 30`;
  for (const p of due) {
    try {
      await refresh(deps, p.id);
    } catch (err) {
      log.error({ err, premiumId: p.id }, "premium reconciliation failed");
    }
  }
}
