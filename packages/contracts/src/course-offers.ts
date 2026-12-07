import { z } from "zod";
import type { PriceVat } from "./vat";

export const OfferInterval = z.enum(["once", "month", "year"]);
export const CreateCourseOffer = z.object({
  title: z.string().trim().min(1).max(180),
  summary: z.string().trim().max(2000).default(""),
  courseIds: z
    .array(z.uuid())
    .min(1)
    .max(50)
    .refine((ids) => new Set(ids).size === ids.length, "duplicate course"),
  amountCents: z.number().int().min(50).max(10_000_000),
  currency: z.enum(["eur", "chf", "gbp", "usd"]).default("eur"),
  interval: OfferInterval,
});
export type CreateCourseOffer = z.infer<typeof CreateCourseOffer>;
export const SetCourseOfferStatus = z.object({ status: z.enum(["published", "archived"]) });
export interface CourseOfferSnapshot {
  title: string;
  summary: string;
  amountCents: number;
  currency: string;
  interval: z.infer<typeof OfferInterval>;
  courses: { id: string; title: string }[];
}
export interface CourseOffer extends CourseOfferSnapshot {
  id: string;
  status: "draft" | "published" | "archived";
}
/** An organisation's published offers, with what buying them asks for (ADR 0285). */
export interface PublicCourseOffers {
  offers: CourseOffer[];
  /** The seller named in the confirmations: the organisation. */
  seller: string;
  /** Two separate withdrawal confirmations instead of the single waiver box. */
  waiverConfirmations: boolean;
  /** What the prices say about VAT (ADR 0287): offers sell on the organisation's own account. */
  vat: PriceVat;
}
export interface CourseOfferPurchase {
  id: string;
  organisation: { slug: string; name: string };
  offer: CourseOfferSnapshot;
  /** Who takes the money (ADR 0270): the organisation's Stripe, with its billing portal, or its Mollie account. */
  provider: "stripe" | "mollie";
  status: "pending" | "active" | "expired" | "cancelled" | "refunded" | "failed";
  subscriptionStatus: string | null;
  access: boolean;
  accessUntil: string | null;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
  buyer?: string | null;
  syncError: boolean;
  checkoutUrl?: string | null;
  payments: {
    id: string;
    amountCents: number;
    currency: string;
    paidAt: string;
    refunded: boolean;
    documentUrl: string | null;
  }[];
  /** The organisation's voucher it runs with (ADR 0223). */
  voucher: {
    code: string;
    percentOff: number | null;
    amountOffCents: number | null;
    currency: string | null;
    duration: "once" | "months";
    months: number | null;
  } | null;
  /** For the buyer: until when they can still withdraw, decided by the server; null for none. */
  withdrawableUntil?: string | null;
}
/** Buying an offer, optionally with the organisation's voucher (ADR 0223). */
export const CourseOfferCheckout = z.object({
  voucher: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{4,32}$/, "4 to 32 letters, digits or dashes")
    .optional(),
  /** Access starts at once and the right of withdrawal ends with it (ADR 0254). */
  waiver: z.boolean().optional(),
  /** Where the organisation asks for two confirmations (ADR 0285): that the right of withdrawal is lost once supply begins. */
  waiverAcknowledged: z.boolean().optional(),
});
export type CourseOfferCheckout = z.input<typeof CourseOfferCheckout>;
