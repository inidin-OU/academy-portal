/** Course access and price settings, and the public catalog: what anyone sees of an organisation's courses. */
import type { CoverCredit } from "../images";
import type { PublicOrganisation, PublicOrganisationRef } from "../organisation";
import type { PublicLiveEvent } from "../live";
import { z } from "zod";
import type { PriceVat, SoldBy } from "../vat";

/** Who may open a course: the whole organisation, or (restricted) only enrolled people and classes. */
export const CourseAccess = z.enum(["organisation", "restricted"]);
/** A course's access setting, as parsed. */
export type CourseAccess = z.infer<typeof CourseAccess>;

/** The currencies a course or an offer can be priced in. */
export const currencies = ["eur", "chf", "usd", "gbp"] as const;

/** Changes to a course's access, its public listing and its price. */
export const CourseSettingsRequest = z.object({
  access: CourseAccess.optional(),
  /** The course's title; its address (slug) stays. */
  title: z.string().trim().min(2).max(200).optional(),
  /** The course's description; an empty one removes it. */
  summary: z.string().trim().max(2000).optional(),
  listedPublicly: z.boolean().optional(),
  /** null: free. Smallest unit (cents); Stripe's minimum is 50. */
  priceCents: z.number().int().min(50).max(10_000_000).nullable().optional(),
  currency: z.enum(currencies).optional(),
});
/** The course settings change, as parsed. */
export type CourseSettingsRequest = z.infer<typeof CourseSettingsRequest>;

/** A course as the organisation's public catalog lists it. */
export interface PublicCourse {
  id: string;
  title: string;
  summary: string;
  priceCents: number | null;
  currency: string;
  lessons: number;
  minutes: number;
  /** Cover image (relative to the API), or null. */
  coverUrl: string | null;
  /** Credit for a library photo or AI picture as the cover. */
  coverCredit: CoverCredit | null;
  /** Average stars from learners who finished it; null without ratings. */
  ratingAverage: number | null;
  ratingCount: number;
}

/** A trainer who chose to appear on the organisation's public pages. */
export interface PublicTrainer {
  id: string;
  name: string;
  headline: string;
  /** Only when the trainer made their photo public. */
  avatarUrl: string | null;
}

/** A trainer's public page: the profile and the courses they offer. */
export interface PublicTrainerDetail extends PublicTrainer {
  organisation: PublicOrganisationRef;
  bio: string;
  /** Courses this trainer created that the organisation offers publicly. */
  courses: PublicCourse[];
}

/** The organisation's public catalog page: its courses, trainers and upcoming sessions. */
export interface PublicCatalog {
  organisation: PublicOrganisation;
  courses: PublicCourse[];
  trainers: PublicTrainer[];
  /** Upcoming public live sessions. */
  events: PublicLiveEvent[];
  /** Whether online payment is available on this deployment. */
  payments: boolean;
}

/** A course's public page: outline, preview video, seller and what buying it asks for. */
export interface PublicCourseDetail extends PublicCourse, SoldBy {
  organisation: PublicOrganisationRef;
  /** The course's preview video (relative URLs, valid for a few hours), or null. */
  previewVideo: { playbackUrl: string; posterUrl: string | null; aiProvider: string | null } | null;
  outline: { title: string; lessons: { title: string; type: string; minutes: number }[] }[];
  payments: boolean;
  /** What the price says about VAT (ADR 0287), from how the seller set up tax. */
  vat: PriceVat;
  /**
   * Whether buying asks for the two separate withdrawal confirmations (ADR 0285): always when the
   * platform resells, else by the organisation's seat and choice; otherwise the single waiver box.
   */
  waiverConfirmations: boolean;
}

/** Whether the signed-in person can open a course, and where buying it stands. */
export interface CourseAccessState {
  access: boolean;
  enrolled: boolean;
  priceCents: number | null;
  currency: string;
  /** The latest order for this course, if any. */
  order: { status: "pending" | "paid" | "expired" | "refunded" | "failed" } | null;
}
