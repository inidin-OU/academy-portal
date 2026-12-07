/**
 * The steps of reading a Premium subscription back from Stripe (ADR 0089, 0092): its Checkout, the subscription with
 * cancelling, resuming and withdrawing, the move of a yearly plan to monthly, and Stripe's portal. Apart from
 * premium/subscriptions.ts, which runs them in order under the row's lock and stores what they found.
 */
import type { PremiumInterval, PremiumSubscriptionStatus } from "@academy/contracts";
import { HttpError } from "../errors.js";
import { offerStripe, providerId } from "../payments/offers-stripe.js";
import { StripeError, type StripeConfig } from "../payments/stripe.js";

const encoded = encodeURIComponent;
/** A Stripe object as offerStripe returns it. */
type StripeObj = Awaited<ReturnType<typeof offerStripe>>;
const seconds = (n: unknown): Date | null =>
  typeof n === "number" && Number.isFinite(n) && n > 0 ? new Date(n * 1000) : null;

/** An https address without credentials, else null. */
export const httpsUrl = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
};

/** The fields of a Premium row (premium_subscriptions) the Stripe steps read. */
export interface SyncedRow {
  id: string;
  accountId: string | null;
  interval: PremiumInterval;
  amountCents: number;
  currency: string;
  stripeAccount: string | null;
  stripeLive: boolean;
  checkoutId: string | null;
  thenMonthCents: number | null;
}

/** What reading Stripe back found for the row; the steps fill it in place, in order. */
export interface Synced {
  status: PremiumSubscriptionStatus;
  subStatus: string | null;
  cancelAtPeriodEnd: boolean;
  periodEnd: Date | null;
  trialEnd: Date | null;
  startedAt: Date | null;
  interval: PremiumInterval;
  amount: number;
  thenMonth: number | null;
  scheduleId: string | null;
  refundedCents: number;
}

/** What the subscription's steps work with: the row, its Checkout and subscription, and what is asked. */
export interface SubSync {
  cfg: StripeConfig;
  p: SyncedRow;
  subId: string;
  session: StripeObj;
  erasing: boolean;
  opts: { cancel?: boolean; resume?: boolean; portal?: boolean; withdraw?: boolean };
}

function statusOf(sub: StripeObj): PremiumSubscriptionStatus {
  const s = String(sub.status);
  if (sub.pause_collection) return "ended";
  if (s === "trialing" || s === "active" || s === "past_due") return s;
  if (s === "incomplete") return "pending";
  return "ended"; // canceled, unpaid, incomplete_expired, paused
}

/** The row's Checkout (`checkoutId`), checked to be its own; closed when `close` and still open. */
export async function readSession(
  cfg: StripeConfig,
  p: SyncedRow,
  checkoutId: string,
  close: boolean,
): Promise<StripeObj> {
  let session = await offerStripe(cfg, "GET", `checkout/sessions/${encoded(checkoutId)}`);
  if (session.metadata?.academy_premium !== p.id || session.mode !== "subscription")
    throw new StripeError(502, "Checkout binding mismatch");
  if (close && session.status === "open")
    session = await offerStripe(
      cfg,
      "POST",
      `checkout/sessions/${encoded(checkoutId)}/expire`,
      {},
      `expire-premium-${p.id}`,
    );
  return session;
}

/** Withdraws, cancels or resumes the subscription as asked; returns it as Stripe has it afterwards. */
async function subscriptionAction(
  x: SubSync,
  sub: StripeObj,
  read: () => Promise<StripeObj>,
  st: Synced,
): Promise<StripeObj> {
  const { cfg, p, subId, erasing, opts } = x;
  const open = !["canceled", "incomplete_expired"].includes(sub.status);
  // A planned move to monthly is a schedule; Stripe changes cancelling only once it is released.
  const release = async () => {
    const s = providerId(sub.schedule);
    if (s) await offerStripe(cfg, "POST", `subscription_schedules/${encoded(s)}/release`, {});
  };
  if ((erasing || opts.withdraw) && open) {
    await release();
    await offerStripe(cfg, "DELETE", `subscriptions/${encoded(subId)}`);
    // Withdrawal: whatever was paid comes back (within the 14 days only the first payment can have been made).
    const inv = sub.latest_invoice;
    if (opts.withdraw && inv && typeof inv === "object" && inv.amount_paid > 0 && providerId(inv.payment_intent)) {
      await offerStripe(
        cfg,
        "POST",
        "refunds",
        {
          payment_intent: providerId(inv.payment_intent),
          reason: "requested_by_customer",
          metadata: { academy_premium: p.id },
        },
        `premium-refund-${inv.id}`,
      );
      st.refundedCents = inv.amount_paid;
    }
    sub = await read();
  } else if (opts.cancel && open && !sub.cancel_at_period_end) {
    await release();
    await offerStripe(cfg, "POST", `subscriptions/${encoded(subId)}`, { cancel_at_period_end: true });
    sub = await read();
  } else if (opts.resume && open && sub.cancel_at_period_end) {
    await offerStripe(cfg, "POST", `subscriptions/${encoded(subId)}`, { cancel_at_period_end: false });
    sub = await read();
  }
  return sub;
}

/** Checks the subscription's price against the row; once the first year is over, the plan runs monthly. */
function applyPrice(p: SyncedRow, price: StripeObj | undefined, st: Synced): void {
  const matches = (cents: number | null, iv: PremiumInterval) =>
    cents !== null &&
    price?.unit_amount === cents &&
    price?.currency === p.currency &&
    price?.recurring?.interval === iv;
  if (matches(p.thenMonthCents, "month") && p.interval === "year") {
    // The first year is over: the plan now runs monthly.
    st.interval = "month";
    st.amount = p.thenMonthCents!;
    st.thenMonth = null;
    st.scheduleId = null;
  } else if (!matches(p.amountCents, p.interval)) throw new StripeError(502, "subscription price mismatch");
}

/** Plans the move to monthly after the first year as a subscription schedule; returns the schedule's id. */
async function scheduleMonthly(x: SubSync, price: StripeObj | undefined, thenMonth: number | null): Promise<string> {
  const { cfg, p, subId } = x;
  const created = await offerStripe(cfg, "POST", "subscription_schedules", { from_subscription: subId });
  const first = created.phases?.[0];
  if (!first?.end_date) throw new StripeError(502, "schedule without a first phase");
  const metadata = { academy_premium: p.id, account_id: p.accountId };
  await offerStripe(cfg, "POST", `subscription_schedules/${encoded(String(created.id))}`, {
    end_behavior: "release",
    proration_behavior: "none",
    phases: [
      {
        items: [{ price: providerId(first.items?.[0]?.price), quantity: 1 }],
        start_date: first.start_date,
        end_date: first.end_date,
        metadata,
      },
      {
        items: [
          {
            quantity: 1,
            price_data: {
              currency: p.currency,
              product: providerId(price?.product),
              unit_amount: thenMonth,
              recurring: { interval: "month" },
              ...(cfg.automaticTax ? { tax_behavior: "inclusive" } : {}),
            },
          },
        ],
        iterations: 1,
        metadata,
        ...(cfg.automaticTax ? { automatic_tax: { enabled: true } } : {}),
      },
    ],
  });
  return String(created.id);
}

/** Reads the subscription, does what is asked, checks it is the row's and fills `st` from it. */
export async function syncSubscription(x: SubSync, st: Synced): Promise<void> {
  const { cfg, p, subId, session, erasing, opts } = x;
  const read = () => offerStripe(cfg, "GET", `subscriptions/${encoded(subId)}`, { expand: ["latest_invoice"] });
  let sub = await read();
  sub = await subscriptionAction(x, sub, read, st);
  if (sub.metadata?.academy_premium !== p.id || providerId(sub.customer) !== providerId(session.customer))
    throw new StripeError(502, "subscription binding mismatch");
  const item = sub.items?.data?.[0],
    price = item?.price;
  applyPrice(p, price, st);
  // A paid yearly plan gets its move to monthly after the first year (not during a trial, whose end the schedule
  // would shift).
  if (
    st.interval === "year" &&
    st.thenMonth &&
    sub.status === "active" &&
    !sub.cancel_at_period_end &&
    !sub.schedule &&
    !erasing &&
    !opts.withdraw
  ) {
    st.scheduleId = await scheduleMonthly(x, price, st.thenMonth);
    sub = await read();
  }
  if (!sub.schedule) st.scheduleId = null;
  st.status = statusOf(sub);
  if (opts.withdraw && st.status === "ended") st.status = "withdrawn";
  st.startedAt = seconds(sub.start_date) ?? st.startedAt;
  st.subStatus = String(sub.status);
  st.cancelAtPeriodEnd = sub.cancel_at_period_end === true;
  st.periodEnd = seconds(sub.cancel_at) ?? seconds(sub.current_period_end);
  st.trialEnd = seconds(sub.trial_end);
}

/** A session in Stripe's portal for the row's customer: invoices, the card, cancelling. */
export async function portalUrl(cfg: StripeConfig, p: SyncedRow, session: StripeObj, webUrl: string): Promise<string> {
  const customer = providerId(session.customer);
  if (!customer) throw new HttpError(409, "premium_not_subscribed", "there is no subscription to manage yet");
  const configuration = await offerStripe(
    cfg,
    "POST",
    "billing_portal/configurations",
    {
      business_profile: { headline: "Academy Pro" },
      features: {
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        subscription_cancel: { enabled: true, mode: "at_period_end" },
      },
    },
    `premium-portal-${p.stripeAccount ?? "server"}-${p.stripeLive}-v1`,
  );
  const portal = await offerStripe(cfg, "POST", "billing_portal/sessions", {
    customer,
    configuration: configuration.id,
    return_url: `${webUrl}/premium`,
  });
  const url = httpsUrl(portal.url);
  if (!url) throw new StripeError(502, "invalid portal URL");
  return url;
}
