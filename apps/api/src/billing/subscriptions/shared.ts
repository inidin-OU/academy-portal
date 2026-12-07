/**
 * What the organisation plan parts share: the row and option types, the plan's price, the error a refused choice
 * is thrown as, small helpers for Stripe's values, and the add-on items' prices. No state lives here.
 */
import type {
  OrganisationAddonKey,
  ChangeOrganisationPlan,
  OrganisationSubscriptionStatus,
  OrganisationSubscriptionView,
  PendingPlanChange,
  PricingPlanKey,
  SubscriptionVoucher,
} from "@academy/contracts";
import type { Config } from "../../config.js";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { providerId } from "../../payments/offers-stripe.js";
import type { StripeConfig } from "../../payments/stripe.js";

/** What the organisation plan functions work with: the database, the server's configuration and a log. */
export interface OrgDeps {
  sql: Sql;
  config: Config;
  /** Where a Stripe clean-up that failed is logged, when the answer to the request can't say it. */
  log?: { error(obj: unknown, msg: string): void };
}

/**
 * A refusal of the choice asked for: a plan that can't be bought, add-ons in its way, nothing to manage yet, a
 * surcharge not paid. It answers the request and says nothing about the row's sync, so refreshOrg doesn't mark
 * the sync as failed for it. Missing configuration and Stripe's errors or mismatches stay plain errors: they do.
 */
export class PlanRefusal extends HttpError {
  constructor(code: string, message: string) {
    super(409, code, message);
  }
}

/** An organisation's plan subscription as stored: one row per Checkout, read back from Stripe. */
export interface OrgSubRow {
  id: string;
  tenantId: string | null;
  plan: PricingPlanKey;
  interval: "month" | "year";
  amountCents: number;
  extraPacks: number;
  extraCents: number | null;
  currency: string;
  stripeAccount: string | null;
  stripeLive: boolean;
  checkoutRequest: Record<string, unknown>;
  checkoutId: string | null;
  checkoutUrl: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  status: OrganisationSubscriptionStatus;
  subscriptionStatus: string | null;
  cancelAtPeriodEnd: boolean;
  periodEnd: Date | null;
  startedAt: Date | null;
  createdAt: Date;
  /** A smaller plan for the next term, held in a Stripe subscription schedule (ADR 0412). */
  pendingChange: PendingPlanChange | null;
  scheduleId: string | null;
}
/** A plan's row in the price list: net prices per month, per year and per pack of 100 learners. */
export interface PlanPrice {
  key: PricingPlanKey;
  monthlyCents: number;
  yearlyCents: number | null;
  extraLearnersCents: number | null;
  currency: string;
  published: boolean;
}

/** Encodes an id for a Stripe path. */
export const encoded = encodeURIComponent;
/** A Stripe timestamp (seconds) as a date; anything else is no date. */
export const seconds = (n: unknown): Date | null =>
  typeof n === "number" && Number.isFinite(n) && n > 0 ? new Date(n * 1000) : null;
/** A URL Stripe returned, only when it is https and carries no user or password. */
export const httpsUrl = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
};
/** The platform's own Stripe account, the one plans are sold in; null when none is connected. */
export const platformStripe = (config: Config): StripeConfig | null => config.stripe ?? null;

/** The subscription as the organisation's administrators see it, with a voucher if one was used. */
export const orgSubscriptionView = (
  r: OrgSubRow,
  voucher: SubscriptionVoucher | null = null,
): OrganisationSubscriptionView => ({
  voucher,
  plan: r.plan,
  interval: r.interval,
  amountCents: r.amountCents,
  extraPacks: r.extraPacks,
  extraCents: r.extraCents,
  currency: r.currency,
  status: r.status,
  periodEnd: r.periodEnd?.toISOString() ?? null,
  cancelAtPeriodEnd: r.cancelAtPeriodEnd,
  pendingChange: r.pendingChange ?? null,
});

/** The organisation's newest subscription that is waiting for payment or running, if any. */
export async function currentOrgSubscription(sql: Sql | Tx, tenantId: string): Promise<OrgSubRow | null> {
  const [r] = await sql<OrgSubRow[]>`select * from organisation_subscriptions where tenant_id = ${tenantId}
    and status in ('pending', 'trialing', 'active', 'past_due') order by created_at desc limit 1`;
  return r ?? null;
}

/** A published, paid plan with a price for the interval, or an error. */
export async function priceOf(
  sql: Sql | Tx,
  plan: PricingPlanKey,
  interval: "month" | "year",
): Promise<{ p: PlanPrice; amount: number }> {
  const [p] = await sql<
    PlanPrice[]
  >`select key, monthly_cents, yearly_cents, extra_learners_cents, currency, published from pricing_plans where key = ${plan}`;
  const amount = interval === "month" ? p?.monthlyCents : p?.yearlyCents;
  if (!p?.published || !amount)
    throw new PlanRefusal("plan_unavailable", "this plan can't be bought for this interval");
  return { p, amount };
}

/** An add-on booked with a plan (ADR 0419): its key and how many. */
export interface PlanAddonChoice {
  addon: OrganisationAddonKey;
  quantity: number;
}

/** The row's status for a Stripe subscription's status; a paused collection counts as ended. */
export function statusOf(sub: Record<string, any>): OrganisationSubscriptionStatus {
  const s = String(sub.status);
  if (sub.pause_collection) return "ended";
  if (s === "trialing" || s === "active" || s === "past_due") return s;
  if (s === "incomplete") return "pending";
  return "ended";
}

/** What a reconciliation does besides reading Stripe back: cancel, resume, change the plan, open the portal. */
export interface ReconcileOpts {
  cancel?: boolean;
  resume?: boolean;
  portal?: boolean;
  change?: Pick<ChangeOrganisationPlan, "atPeriodEnd" | "cancelAddons"> & {
    plan: PricingPlanKey;
    interval: "month" | "year";
    extraPacks: number;
  };
  withdrawChange?: boolean;
}

/** What a plan, its packs and its price come to per term. */
export const termCents = (amount: number, extraCents: number | null, packs: number) =>
  amount + (extraCents ?? 0) * packs;

/** Recurring add-ons on the subscription (ADR 0415): one row and one Stripe item per unit. */
export interface AddonItemRow {
  id: string;
  addon: OrganisationAddonKey;
  status: "requested" | "active" | "ending" | "ended";
  unitCents: number;
  interval: "month" | "year";
  stripeItemId: string | null;
  endsAt: Date | null;
}
/** A Stripe item of an add-on: its product is the add-on's own, its metadata names the row. */
export const isAddonItem = (i: Record<string, any>) =>
  String(providerId(i.price?.product) ?? "").startsWith("academy_addon_");
/** The Stripe product an add-on is sold as, with a fixed id and the name invoices show. */
export const addonProductOf = (key: string) => ({
  id: `academy_addon_${key}`,
  name:
    key === "lab_node" ? "Academy lab node" : key === "storage_100gb" ? "Academy +100 GB storage" : `Academy ${key}`,
});
/** An add-on's net price per term: the catalogue's yearly price, or twelve months. */
export const addonUnit = (
  a: { monthlyCents: number | null; yearlyCents: number | null },
  interval: "month" | "year",
) => (interval === "month" ? a.monthlyCents! : (a.yearlyCents ?? a.monthlyCents! * 12));
