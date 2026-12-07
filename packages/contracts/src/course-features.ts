import { z } from "zod";
import type { OrderSize } from "./mentor";
import type { PriceVat } from "./vat";

/**
 * Course features (ADR 0437): a course on request is its base and the features bought with it or
 * later, each for points (Pro, and points from free vouchers) or with money. Organisations have no
 * points; their courses carry the price the organisation sets.
 *
 * - `read_aloud`: every lesson read aloud as it stands;
 * - `audio_narrated`: the audio version, a script for listening read by one voice, with spoken
 *   review questions, offline in the learning app;
 * - `audio_dialog`: the same as a conversation of two voices.
 * The transcript of what is spoken comes with each of them and costs nothing.
 */
export const courseFeatureKeys = ["read_aloud", "audio_narrated", "audio_dialog"] as const;
export const CourseFeatureKey = z.enum(courseFeatureKeys);
export type CourseFeatureKey = z.infer<typeof CourseFeatureKey>;

/** A feature's points and list price in cents for each course size. */
export const CourseFeaturePrice = z.object({
  points: z.number().int().min(0).max(1000),
  cents: z.number().int().min(0).max(100_000),
});
export const CourseFeaturePrices = z.object({
  short: CourseFeaturePrice,
  medium: CourseFeaturePrice,
  long: CourseFeaturePrice,
});
export type CourseFeaturePrices = z.infer<typeof CourseFeaturePrices>;

/** The catalogue as the admin console keeps it. */
export interface CourseFeatureCatalogueEntry {
  key: CourseFeatureKey;
  prices: CourseFeaturePrices;
  audience: ("pro" | "free")[];
  published: boolean;
  position: number;
}

/** What one feature costs this person, for one size. */
export interface CourseFeatureOffer {
  key: CourseFeatureKey;
  points: number;
  /** What this person pays in money (Pro: less its discount). */
  cents: number;
  listCents: number;
}

/** The status of a feature the person has for a course. */
export type CourseFeatureStatus = "pending" | "ordered" | "ready" | "failed" | "returned";

/** A course's features for its owner: what they have, and what they can add (`GET /v1/me/courses/:id/features`). */
export interface CourseFeaturesView {
  courseId: string;
  size: OrderSize;
  /** points: Pro or points left; money: a purchase with money; none: not here (organisation's course, payments off). */
  pay: "points" | "money" | "none";
  balance: number | null;
  /** May pay with money (Stripe is set up). */
  money: boolean;
  discountPercent: number | null;
  currency: "EUR";
  vat: PriceVat;
  features: (CourseFeatureOffer & { status: CourseFeatureStatus | null })[];
}

/** Adds features to a course the person owns. */
export const OrderCourseFeaturesRequest = z.object({
  features: z.array(CourseFeatureKey).min(1).max(courseFeatureKeys.length),
  /** Pay with points (the default where there are enough) or with money. */
  pay: z.enum(["points", "money"]).optional(),
  /** The express consent that making it starts at once (ADR 0285). */
  waiver: z.boolean().default(false),
  /** Paid with money: the acknowledgement that the right of withdrawal ends when making it starts. */
  waiverAcknowledged: z.boolean().optional(),
});
export type OrderCourseFeaturesRequest = z.input<typeof OrderCourseFeaturesRequest>;

/** A later purchase of features, as its owner sees it (with the withdrawal it still allows). */
export interface CourseFeatureOrderView {
  id: string;
  courseId: string;
  features: CourseFeatureKey[];
  pay: "points" | "money";
  points: number | null;
  amountCents: number | null;
  status: "pending" | "paid" | "failed" | "expired" | "refunded";
  createdAt: string;
  withdrawableUntil: string | null;
}
