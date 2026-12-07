/** How people pay an organisation: payment on invoice, the payer's details, and vouchers at checkout. */
import { z } from "zod";
import type { PriceVat } from "../vat";

/** The organisation's choice to offer payment on invoice, and its terms. */
export const InvoicePaymentOptionsRequest = z.object({
  enabled: z.boolean(),
  dueDays: z.number().int().min(1).max(90).default(14),
  access: z.enum(["booking", "payment"]).default("payment"),
});
/** The invoice payment options as sent, before defaults apply. */
export type InvoicePaymentOptionsRequest = z.input<typeof InvoicePaymentOptionsRequest>;

/** How a signed-in person can pay this organisation: online now, and on invoice when it offers that. */
export interface PaymentOptions {
  checkout: boolean;
  /** On invoice, with what its price says about VAT (ADR 0287): the organisation's own Stripe decides. */
  invoice: { dueDays: number; access: "booking" | "payment"; vat: PriceVat } | null;
  /**
   * Klarna through the marketplace's provider (ADR 0205): `address` when the provider needs the
   * buyer's name and billing address from Academy (Mollie, Mangopay), else it is chosen on the
   * provider's own page.
   */
  klarna: { address: boolean } | null;
}

/** Who an invoice is made out to: a company or a person, with the address (and VAT ID) it needs. */
export const BillingDetails = z.object({
  name: z.string().trim().min(1).max(200),
  /** Where the invoice goes; the person's own email when left out. */
  email: z.email().optional(),
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).optional(),
  postalCode: z.string().trim().min(1).max(20),
  city: z.string().trim().min(1).max(100),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "a two-letter country code"),
  vatId: z.string().trim().max(30).optional(),
});
/** The billing details, as parsed. */
export type BillingDetails = z.infer<typeof BillingDetails>;

/** Who pays with Klarna, for the providers that need it from Academy: passed on, not kept (ADR 0205). */
export const KlarnaPayer = z.object({
  givenName: z.string().trim().min(2).max(100),
  familyName: z.string().trim().min(2).max(100),
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).optional(),
  postalCode: z.string().trim().min(1).max(20),
  city: z.string().trim().min(1).max(100),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "a two-letter country code"),
});
/** The Klarna payer, as parsed. */
export type KlarnaPayer = z.infer<typeof KlarnaPayer>;

/**
 * Booking on invoice: a course, a live session or a mentoring package (same paths as checkout,
 * ending in /invoice).
 */
export const InvoicePaymentRequest = z.object({
  billing: BillingDetails,
  voucher: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{4,32}$/)
    .optional(),
  invite: z.string().max(64).optional(),
  /** The buyer's waiver where the purchase asks for one (withdrawalWaiverFor, ADR 0254). */
  waiver: z.boolean().optional(),
  /**
   * Where digital content needs two confirmations (ADR 0285): the second box, that the right of
   * withdrawal is lost once supply begins; `waiver` is then the first, the express consent.
   */
  waiverAcknowledged: z.boolean().optional(),
});
/** The booking on invoice as sent, before parsing. */
export type InvoicePaymentRequest = z.input<typeof InvoicePaymentRequest>;

/** The result of a booking on invoice: the order, whether access starts now, and the invoice. */
export interface InvoiceBooking {
  orderId: string;
  /** The person can use what they booked now (access on booking, or nothing left to pay). */
  access: boolean;
  /** Stripe's page of the invoice, with the bank details and the PDF. */
  invoiceUrl: string | null;
  dueAt: string | null;
}

// ── Vouchers (ADR 0023) ───────────────────────────────────────────────────

/** What a voucher is for: everything the organisation sells, or one kind of offer (optionally one offer). */
export const VoucherAppliesTo = z.enum(["all", "course", "live", "mentoring", "offer"]);
/** What a voucher applies to, as parsed. */
export type VoucherAppliesTo = z.infer<typeof VoucherAppliesTo>;

/** A voucher code: letters, digits and dashes; entered in any case. */
export const VoucherCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{4,32}$/, "4 to 32 letters, digits or dashes");

/** A new voucher: a percentage or an amount off, what it applies to, and its limits. */
export const CreateVoucherRequest = z
  .object({
    /** Left out: one is made up. */
    code: VoucherCode.optional(),
    /** Personal: only this learner can redeem it, and sees it in My learning. */
    userId: z.uuid().optional(),
    percentOff: z.number().int().min(1).max(100).optional(),
    amountOffCents: z.number().int().min(1).max(100_000_00).optional(),
    currency: z
      .string()
      .regex(/^[a-z]{3}$/)
      .optional(),
    appliesTo: VoucherAppliesTo.default("all"),
    itemId: z.uuid().optional(),
    validUntil: z.iso.datetime({ offset: true }).optional(),
    maxRedemptions: z.number().int().min(1).max(100_000).optional(),
    note: z.string().trim().max(200).default(""),
    /** On a course subscription (ADR 0223): the next payment only, or every payment for this many months. */
    duration: z.enum(["once", "months"]).default("once"),
    durationMonths: z.number().int().min(1).max(36).optional(),
  })
  .refine((v) => (v.percentOff === undefined) !== (v.amountOffCents === undefined), {
    message: "give either percentOff or amountOffCents",
  })
  .refine((v) => v.amountOffCents === undefined || v.currency !== undefined, {
    message: "an amount needs its currency",
  })
  .refine((v) => v.itemId === undefined || v.appliesTo !== "all", { message: "one offer needs its kind" })
  .refine((v) => (v.duration === "months") === (v.durationMonths !== undefined), {
    message: "months need their number",
    path: ["durationMonths"],
  });
/** The new voucher as sent, before defaults apply. */
export type CreateVoucherRequest = z.input<typeof CreateVoucherRequest>;

/** A voucher in the organisation's list, with how often it was redeemed. */
export interface VoucherView {
  id: string;
  code: string;
  learner: { id: string; name: string; email: string } | null;
  percentOff: number | null;
  amountOffCents: number | null;
  currency: string | null;
  appliesTo: VoucherAppliesTo;
  item: { id: string; title: string } | null;
  validUntil: string | null;
  maxRedemptions: number | null;
  /** On a course subscription: once, or for this many months (ADR 0223). */
  duration: "once" | "months";
  durationMonths: number | null;
  /** Paid bookings with it. */
  redeemed: number;
  note: string;
  createdAt: string;
  revokedAt: string | null;
  /** Can be redeemed now: not revoked, not expired, not used up. */
  active: boolean;
  /** Just created for a learner who agreed to be emailed: the voucher went out by email too. */
  emailed?: boolean;
}

/** A personal voucher a learner got from an organisation (My learning). */
export interface MyVoucher {
  code: string;
  organisation: { slug: string; name: string };
  percentOff: number | null;
  amountOffCents: number | null;
  currency: string | null;
  appliesTo: VoucherAppliesTo;
  itemTitle: string | null;
  validUntil: string | null;
}

/**
 * Signed-in checkouts (course, live session, mentoring package) take a voucher code, and the payer
 * when they pay with Klarna through a provider that needs their address (PaymentOptions.klarna).
 */
export const CheckoutVoucherRequest = z.object({
  voucher: VoucherCode.optional(),
  klarna: KlarnaPayer.optional(),
  /** The buyer's waiver where the purchase asks for one (withdrawalWaiverFor, ADR 0254). */
  waiver: z.boolean().optional(),
  /**
   * Where digital content needs two confirmations (ADR 0285): the second box, that the right of
   * withdrawal is lost once supply begins; `waiver` is then the first, the express consent.
   */
  waiverAcknowledged: z.boolean().optional(),
});
