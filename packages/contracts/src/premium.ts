import type { SubscriptionVoucher } from "./platform-finance";
import { z } from "zod";
import type { PriceVat } from "./vat";

/**
 * What Pro for learners unlocks (ADR 0089, 0095). The AI features are free for
 * everyone; Pro sells functions for learning better organised and more personally. Add a key here,
 * its texts (premium.features.*) and gate the function with `premiumActive` in the API. While the
 * list is empty, the Premium page offers nothing to buy.
 */
export type PremiumFeature = "planner" | "ownDocuments" | "flashcards" | "insights" | "lab";
export const PREMIUM_FEATURES: readonly PremiumFeature[] = ["planner", "ownDocuments", "flashcards", "insights", "lab"];
export type PremiumInterval = "month" | "year";
export type PremiumSubscriptionStatus =
  "pending" | "trialing" | "active" | "past_due" | "ended" | "expired" | "withdrawn";

export interface PremiumSubscriptionView {
  interval: PremiumInterval;
  amountCents: number;
  currency: string;
  status: PremiumSubscriptionStatus;
  /** End of the paid (or trial) period: the next renewal, or the last day when cancelled. */
  periodEnd: string | null;
  trialEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /** Yearly plan: the monthly price it continues at after its first year (null once monthly). */
  thenMonthCents: number | null;
  /** Until when the contract can still be withdrawn from (14 days from its start). */
  withdrawableUntil: string | null;
  /** The platform voucher it runs with (ADR 0222). */
  voucher: SubscriptionVoucher | null;
}

/** The Premium page of a learner. */
export interface PremiumView {
  /** Whether Premium can be bought now (platform Stripe connected, a price and published terms). */
  available: boolean;
  /** Only the platform's own learners buy Premium; members of an organisation get its functions from it. */
  eligible: boolean;
  features: PremiumFeature[];
  prices: { interval: PremiumInterval; amountCents: number; currency: string }[];
  trialDays: number;
  /** A trial is offered once per account. */
  trialAvailable: boolean;
  termsUrl: string | null;
  dailyRequests: number;
  active: boolean;
  /** manual: set by the platform team; subscription: bought here. */
  source: "manual" | "subscription" | null;
  /** Pro given by hand: its last day (YYYY-MM-DD). A subscription: the instant its term ends (ADR 0535 Z6). */
  until: string | null;
  subscription: PremiumSubscriptionView | null;
  /** What the prices say about VAT (ADR 0287): the platform sells, by its Stripe Tax. */
  vat: PriceVat;
}
export const StartPremiumCheckout = z.object({
  interval: z.enum(["month", "year"]),
  acceptTerms: z.literal(true),
  /** A platform voucher's code (ADR 0222). */
  voucher: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{4,32}$/, "4 to 32 letters, digits or dashes")
    .optional(),
});
export type StartPremiumCheckout = z.input<typeof StartPremiumCheckout>;

/**
 * Which contract a declaration is about (ADR 0277): Pro with the platform, a purchase from an
 * organisation (a course, a course subscription, a live date, mentoring), or a course on request or a
 * point pack, which the platform sells.
 */
export const terminationContracts = ["premium", "organisation", "academy"] as const;
export type TerminationContract = (typeof terminationContracts)[number];

/**
 * A declaration to cancel or withdraw (§ 312k BGB, Art. 11a Consumer Rights Directive; ADR 0281):
 * made signed in, for the account's own contracts.
 */
export const ContractDeclaration = z.object({
  kind: z.enum(["cancel", "withdraw"]),
  contract: z.enum(terminationContracts).default("premium"),
  /** How the person names the contract: an order number, the course, the organisation. */
  reference: z.string().trim().max(500).default(""),
  /** Cancellation for good cause (außerordentlich), with its reason; the team reviews it. */
  extraordinary: z.boolean().default(false),
  reason: z.string().trim().max(2000).default(""),
});
export type ContractDeclaration = z.input<typeof ContractDeclaration>;

/**
 * Pro is handled at once; a declaration about any other contract is only "received": passed on to
 * the seller, which the confirmation email names (the page never says whom an address bought from).
 */
export type PremiumTerminationOutcome =
  "cancelled" | "withdrawn" | "already_ended" | "not_found" | "late_withdrawal" | "received";
/** What the confirmation page shows (and the email repeats). */
export interface PremiumTerminationReceipt {
  kind: "cancel" | "withdraw";
  contract: TerminationContract;
  receivedAt: string;
  outcome: PremiumTerminationOutcome;
  /** When Premium ends (cancelled) or ended (withdrawn). */
  effectiveAt: string | null;
  refundedCents: number;
  currency: string | null;
  /** The team reviews it (cancellation for good cause, withdrawal after 14 days). */
  review: boolean;
}
