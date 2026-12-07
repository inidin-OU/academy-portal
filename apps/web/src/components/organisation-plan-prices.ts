// The plan dialog's prices (components/organisation-plan-dialog.tsx, ADR 0419): the plan, packs and add-ons
// for the chosen term, and when a change of a running plan takes effect.
import {
  planChangeTiming,
  upgradeSurcharge,
  type OrganisationAddonKey,
  type OrganisationPlanView,
  type PlanOffer,
  type PricingPlanKey,
  type PublicAddon,
} from "@academy/contracts";

/** A plan that is paid for. */
export type PaidPlan = Exclude<PricingPlanKey, "free">;
/** The term everything in the dialog is priced for. */
export type Interval = "month" | "year";
/** The organisation's running plan. */
export type Subscription = NonNullable<OrganisationPlanView["subscription"]>;
/** How many of each add-on are chosen. */
export type AddonCounts = Partial<Record<OrganisationAddonKey, number>>;

/** What the plan dialog may book with a plan: add-ons paid once, and lab nodes (ADR 0419). */
const bookable = (a: PublicAddon, plan: PricingPlanKey) =>
  a.plans.includes(plan) &&
  ((a.kind === "one_time" && a.onceCents !== null) || (a.kind === "recurring" && a.key === "lab_node"));

/** A plan's price for the term: monthly or yearly (null where it has no yearly price). */
export const priceIn = (o: PlanOffer, interval: Interval) => (interval === "year" ? o.yearlyCents : o.monthlyCents);

/** A lab node's price for the term: monthly, or yearly (twelve months where it has no yearly price). */
export const nodeUnitOf = (a: PublicAddon, interval: Interval) =>
  interval === "year" ? (a.yearlyCents ?? (a.monthlyCents ?? 0) * 12) : (a.monthlyCents ?? 0);

/** What is chosen in the dialog: the plan, the term, the packs of learners and the add-ons. */
export interface Choice {
  view: OrganisationPlanView;
  plan: PaidPlan;
  interval: Interval;
  packs: number;
  addons: AddonCounts;
}

/** The plan's and the packs' prices for the term, and what they come to together. */
export function planPrices({ view, plan, interval, packs }: Choice) {
  const offer = view.offers.find((o) => o.key === plan);
  const planCents = offer ? priceIn(offer, interval) : null;
  const packCents = offer?.extraLearnersCents ? offer.extraLearnersCents * (interval === "year" ? 12 : 1) : null;
  const packCount = packCents ? packs : 0;
  const termCents = (planCents ?? 0) + (packCents ?? 0) * packCount;
  return { offer, planCents, packCents, packCount, termCents };
}

/**
 * The add-ons offered with a first booking (a running plan gets them on the plan page, outside the dialog),
 * and those chosen.
 */
export function addonChoice({ view, plan, interval, addons }: Choice) {
  const offered = view.subscription ? [] : view.catalogue.filter((a) => bookable(a, plan));
  const chosen = offered
    .filter((a) => (addons[a.key] ?? 0) > 0)
    .map((a) => ({ a, qty: Math.min(a.maxQuantity, addons[a.key]!) }));
  const once = chosen.filter((c) => c.a.kind === "one_time");
  const nodes = chosen.filter((c) => c.a.kind === "recurring");
  const onceCents = once.reduce((sum, c) => sum + (c.a.onceCents ?? 0) * c.qty, 0);
  const nodeCents = nodes.reduce((sum, c) => sum + nodeUnitOf(c.a, interval) * c.qty, 0);
  return { offered, chosen, once, nodes, onceCents, nodeCents };
}

/** The plan's and the packs' prices for the term (planPrices). */
export type Prices = ReturnType<typeof planPrices>;

/** Yearly to monthly: the choice priced for a year says whether it is an upgrade for the rest of the year. */
const yearTotalOf = (sub: Subscription | null, interval: Interval, { offer, packCount }: Prices) =>
  offer && sub?.interval === "year" && interval === "month"
    ? (offer.yearlyCents ?? offer.monthlyCents * 12) +
      (offer.extraLearnersCents ? offer.extraLearnersCents * 12 * packCount : 0)
    : undefined;

/** The surcharge for the rest of the paid year, by days (the invoice says the exact amount). */
const surchargeFor = (periodEnd: string, subTotal: number, yearTotal: number) => {
  const end = new Date(periodEnd);
  const start = new Date(end);
  start.setUTCFullYear(end.getUTCFullYear() - 1);
  return upgradeSurcharge(subTotal, yearTotal, new Date(), start, end);
};

/** Whether the choice is the running plan, when a change takes effect, its surcharge, and whether it can be booked. */
export function changeOf({ view, plan, interval }: Choice, prices: Prices) {
  const sub = view.subscription;
  const { planCents, packCount, termCents } = prices;
  const same = !!sub && sub.plan === plan && sub.interval === interval && sub.extraPacks === packCount;
  const subTotal = sub ? sub.amountCents + (sub.extraCents ?? 0) * sub.extraPacks : 0;
  const yearTotal = yearTotalOf(sub, interval, prices);
  const timing =
    sub && planCents !== null
      ? planChangeTiming(
          { interval: sub.interval, totalCents: subTotal },
          { interval, totalCents: termCents, ...(yearTotal !== undefined ? { yearlyTotalCents: yearTotal } : {}) },
        )
      : "now";
  const surcharge =
    timing === "upgrade_now" && sub?.periodEnd && yearTotal !== undefined
      ? surchargeFor(sub.periodEnd, subTotal, yearTotal)
      : null;
  return { same, timing, surcharge, ready: planCents !== null && !same };
}

/** What a change of the running plan means (changeOf). */
export type Change = ReturnType<typeof changeOf>;
