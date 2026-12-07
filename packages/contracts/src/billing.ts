/** Public catalogue, checkout contracts and subscription terms shared by the API and plan dialog. */
import type { SubscriptionVoucher } from "./platform-finance";
import { z } from "zod";
import {
  ORGANISATION_ADDONS,
  type OrganisationAddonKey,
  type PlanQuotas,
  type PricingPlanKey,
  type PublicAddon,
} from "./pricing";

/** Plans for organisations (ADR 0098): what the organisation is on, what it used, and how it pays. */

export interface OrganisationUsage {
  /** The month counted, YYYY-MM: the organisation's plan month, in its own zone (ADR 0535, stage 2). */
  month: string;
  /** The organisation's zone its plan month counts in (IANA name). */
  timeZone: string;
  /** Not counting people from a foreign LMS (ADR 0429, point 7): they are `lmsGuests`. */
  activeLearners: number;
  /** People who came from a foreign LMS (cmi5, LTI) this month, each launch's guest once (ADR 0429). */
  lmsGuests: number;
  mediaBytes: number;
  knowledgeBytes: number;
  knowledgeDocuments: number;
  knowledgeSources: number;
  liveMinutes: number;
  creativeRooms: number;
  /** The code lab (ADR 0201): session minutes this month, stored lab work, the most places taken at once this month. */
  labMinutes: number;
  labBytes: number;
  labPeakPlaces: number;
  /** The course factory (ADR 0413): runs this month on the plan, and runs left from packs. */
  factoryRuns: number;
  runCredits: number;
}

export type OrganisationSubscriptionStatus = "pending" | "trialing" | "active" | "past_due" | "ended" | "expired";
export interface OrganisationSubscriptionView {
  plan: PricingPlanKey;
  interval: "month" | "year";
  amountCents: number;
  extraPacks: number;
  extraCents: number | null;
  currency: string;
  status: OrganisationSubscriptionStatus;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /** The platform voucher it runs with (ADR 0222). */
  voucher: SubscriptionVoucher | null;
  /** A smaller plan chosen for the next term (ADR 0412): it starts on `from`, until then nothing changes. */
  pendingChange: PendingPlanChange | null;
}

/** The terms and conditional cancellations due when the current paid period ends. */
export interface PendingPlanChange {
  plan: PricingPlanKey;
  interval: "month" | "year";
  extraPacks: number;
  amountCents: number;
  extraCents: number | null;
  /** When it takes effect: the end of the paid term. */
  from: string;
  /** The add-ons' prices for the new term, per add-on row (ADR 0415). */
  addonUnits?: Record<string, number>;
  /** Individually confirmed add-ons that end only if this change is applied. */
  cancelAddons?: { id: string; addon: OrganisationAddonKey }[];
}

/** Whether the catalogue offers an add-on on the current plan and on the next one, if chosen. */
export function addonFitsPlans(plans: readonly PricingPlanKey[], current: PricingPlanKey, next?: PricingPlanKey) {
  return plans.includes(current) && (!next || plans.includes(next));
}

/** A previously cancelled add-on can be left out once its paid term ends. */
export function addonEndsBy(status: string, endsAt: Date | string | null, changeAt: Date | string) {
  return (
    status === "ended" ||
    (status === "ending" && endsAt !== null && new Date(endsAt).getTime() <= new Date(changeAt).getTime())
  );
}

/**
 * When a plan change takes effect (ADR 0412): more (a bigger plan, more packs, monthly to a yearly
 * plan that costs at least today's month) at once, with Stripe charging the difference for the rest
 * of the term; less (a smaller plan, fewer packs, yearly to monthly, monthly to a yearly plan that
 * costs less than today's month) at the end of the paid term, so nothing paid for is given back as
 * credit. Monthly to yearly at once credits the month's unused rest against the year: only a year
 * that costs at least that month leaves no credit over (else a dear monthly plan would turn into
 * a cheap yearly one at once, with up to the month's price as credit).
 *
 * Yearly to monthly: the monthly rhythm starts when the paid year
 * ends. A bigger plan (`yearlyTotalCents`: the new choice priced for a year, more than today's year)
 * is `upgrade_now`: it applies at once for the rest of the year, the organisation pays the difference
 * pro rata by days on one invoice (`upgradeSurcharge`), and from the year's end the plan runs monthly.
 */
export type PlanChangeTiming = "now" | "period_end" | "upgrade_now";
export function planChangeTiming(
  from: { interval: "month" | "year"; totalCents: number },
  to: { interval: "month" | "year"; totalCents: number; yearlyTotalCents?: number },
): PlanChangeTiming {
  if (from.interval === "year" && to.interval === "month") {
    return to.yearlyTotalCents !== undefined && to.yearlyTotalCents > from.totalCents ? "upgrade_now" : "period_end";
  }
  return to.totalCents >= from.totalCents ? "now" : "period_end";
}

const DAY_MS = 86_400_000;
/**
 * The surcharge for a bigger plan for the rest of a paid term, pro rata by days: the
 * difference of the two term prices times the days left (today counts) over the term's days. Net cents.
 */
export function upgradeSurcharge(
  fromTotalCents: number,
  toTotalCents: number,
  now: Date,
  periodStart: Date,
  periodEnd: Date,
): { cents: number; daysLeft: number; termDays: number } {
  const termDays = Math.max(1, Math.round((periodEnd.getTime() - periodStart.getTime()) / DAY_MS));
  const daysLeft = Math.min(termDays, Math.max(0, Math.ceil((periodEnd.getTime() - now.getTime()) / DAY_MS)));
  return {
    cents: Math.max(0, Math.round(((toTotalCents - fromTotalCents) * daysLeft) / termDays)),
    daysLeft,
    termDays,
  };
}

/** A plan the organisation can choose (published, paid). Prices are net. */
export interface PlanOffer {
  key: PricingPlanKey;
  monthlyCents: number;
  yearlyCents: number | null;
  learners: number;
  extraLearnersCents: number | null;
  quotas: PlanQuotas;
}

export interface OrganisationPlanView {
  plan: PricingPlanKey;
  source: "manual" | "subscription" | "free";
  /** Quotas only apply while the plan is published under Platform → Pricing. */
  enforced: boolean;
  learners: number;
  extraPacks: number;
  quotas: PlanQuotas;
  /** A plan given by hand: its last day (YYYY-MM-DD). A subscription: the instant its paid term ends (ADR 0535 Z6). */
  until: string | null;
  /**
   * The plan came with a beta code (ADR 0408). Once the platform set its end (`until`), the
   * organisation may choose a plan of its own, and that replaces the beta plan at once.
   */
  beta: boolean;
  usage: OrganisationUsage;
  subscription: OrganisationSubscriptionView | null;
  offers: PlanOffer[];
  /** Plans can be bought here (the platform's Stripe is connected and plans are published). */
  canBuy: boolean;
  /** Published add-ons for the organisation's plan (ADR 0412). */
  addons: PublicAddon[];
  /** Every published add-on with the plans it is for: what the plan dialog offers with each plan (ADR 0419). */
  catalogue: PublicAddon[];
  /** What the organisation bought or asked for lately (ADR 0413). */
  addonOrders: AddonOrderView[];
  /** Add-ons on the plan's subscription, e.g. its own lab nodes (ADR 0415). */
  recurringAddons: RecurringAddonView[];
}

/**
 * A recurring add-on (ADR 0415): ordered (the team sets it up, nothing charged yet), active
 * (charged with the plan from `activeFrom`), ending (cancelled, runs until `endsAt`), ended.
 */
export interface RecurringAddonView {
  /** Eligible plans for this order, including add-ons no longer offered for sale. */
  plans?: PricingPlanKey[];
  id: string;
  addon: "lab_node" | "storage_100gb";
  status: "requested" | "active" | "ending" | "ended";
  unitCents: number;
  interval: "month" | "year";
  requestedAt: string;
  activeFrom: string | null;
  endsAt: string | null;
}

export type AddonOrderStatus = "pending" | "paid" | "fulfilled" | "requested" | "refunded" | "expired";
export interface AddonOrderView {
  id: string;
  addon: OrganisationAddonKey;
  quantity: number;
  amountCents: number | null;
  currency: string;
  status: AddonOrderStatus;
  createdAt: string;
  paidAt: string | null;
}

/** An add-on paid once (ADR 0413): onboarding, packs of factory runs. Net; the VAT ID is asked at Stripe. */
export const StartAddonCheckout = z.object({
  addon: z.enum(ORGANISATION_ADDONS),
  quantity: z.int().min(1).max(1000).default(1),
});
export type StartAddonCheckout = z.input<typeof StartAddonCheckout>;
/** An add-on quoted by the platform's team (hours, Enterprise onboarding): a ticket with what is needed. */
export const RequestAddon = z.object({
  addon: z.enum(ORGANISATION_ADDONS),
  quantity: z.int().min(1).max(1000).default(1),
  message: z.string().trim().min(10).max(4000),
});
export type RequestAddon = z.input<typeof RequestAddon>;

export const StartOrganisationCheckout = z.object({
  plan: z.enum(["pro", "business", "enterprise"]),
  interval: z.enum(["month", "year"]),
  extraPacks: z.int().min(0).max(1000).default(0),
  /** A platform voucher's code (ADR 0222). */
  voucher: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{4,32}$/, "4 to 32 letters, digits or dashes")
    .optional(),
  /**
   * Add-ons booked with the plan (ADR 0419): those paid once go on the same Checkout, lab nodes are
   * ordered with it and charged once connected. Each add-on at most once in the list.
   */
  addons: z
    .array(z.object({ addon: z.enum(ORGANISATION_ADDONS), quantity: z.int().min(1).max(1000).default(1) }))
    .max(ORGANISATION_ADDONS.length)
    .default([])
    .refine((list) => new Set(list.map((a) => a.addon)).size === list.length, "each add-on once"),
});
export type StartOrganisationCheckout = z.input<typeof StartOrganisationCheckout>;
/** A new plan choice and the specific add-ons the administrator agrees to end with it. */
export const ChangeOrganisationPlan = StartOrganisationCheckout.omit({ voucher: true, addons: true }).extend({
  atPeriodEnd: z.boolean().optional(),
  cancelAddons: z.array(z.uuid()).max(1000).optional(),
});
export type ChangeOrganisationPlan = z.input<typeof ChangeOrganisationPlan>;
