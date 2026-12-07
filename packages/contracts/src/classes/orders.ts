/** Orders and purchases, and the organisation's learners with what it sold them (Admin → Learners). */
import { z } from "zod";
import type { WithdrawalWaiver } from "./withdrawal";

/** An order for a course or a live session, as the selling organisation sees it. */
export interface OrderView {
  id: string;
  /** What was bought: a course or a live session. */
  courseId: string | null;
  liveSessionId: string | null;
  /** Title of the course or session. */
  courseTitle: string;
  buyer: string | null;
  email: string | null;
  amountCents: number;
  currency: string;
  status: "pending" | "paid" | "expired" | "refunded" | "failed";
  createdAt: string;
  paidAt: string | null;
  /** When the buyer waived before paying, and which waiver (ADR 0254); null without one. */
  waiverAt: string | null;
  waiverKind: WithdrawalWaiver | null;
  /** Both statements were given, the consent and the acknowledgement (ADR 0285), at waiverAt. */
  waiverTwoStep: boolean;
}

/**
 * Something the person bought from an organisation (Purchases & invoices): each organisation sells
 * through its own Stripe and issues the invoice; the platform only shows it.
 */
export interface MyPurchase {
  id: string;
  organisation: { slug: string; name: string };
  item: { kind: "course" | "live" | "mentoring"; title: string };
  /** What was paid. */
  amountCents: number;
  currency: string;
  /** Before the discount; null for purchases recorded before these details were kept. */
  subtotalCents: number | null;
  discountCents: number;
  /** The tax included; null when unknown. */
  taxCents: number | null;
  status: OrderView["status"];
  createdAt: string;
  paidAt: string | null;
  refundedAt: string | null;
  invoiceNumber: string | null;
  /** Booked on invoice and not paid yet: by when. */
  dueAt: string | null;
  /** An invoice or receipt can be opened (GET /v1/me/purchases/:id/document). */
  document: boolean;
  /**
   * Until when the person can still withdraw from this purchase, decided by the server (Art. 9, 16
   * Consumer Rights Directive): the withdrawal button at the purchase shows until then; null for none.
   */
  withdrawableUntil: string | null;
}

/**
 * A learner as the organisation's administrators see them under Learners (ADR 0023): free learners
 * from the catalog (`external`, read-only: their platform account is their own) and the
 * organisation's own learners. Only what the organisation itself sold and taught them.
 */
export interface LearnerSummary {
  id: string;
  name: string;
  email: string;
  external: boolean;
  /** Since when they learn here. */
  since: string;
  lastActiveAt: string | null;
  /** Courses they are enrolled in. */
  courses: number;
  /** Paid purchases, and how much per currency. */
  bookings: number;
  paid: { currency: string; cents: number }[];
  /** Purchases started but not paid. */
  open: number;
  refunded: number;
  /** Agreed to be emailed about the organisation's offers (vouchers, new courses). */
  contactConsent: boolean;
}

/**
 * A learner agrees to (or withdraws) being emailed about an organisation's offers; without
 * `organisation`, the one of this session.
 */
export const ContactConsentRequest = z.object({
  consent: z.boolean(),
  organisation: z.string().max(64).optional(),
  /** A consent (ADR 0293): the version of the text the person was shown, to give it, and its language. */
  version: z.string().max(40).optional(),
  locale: z.string().max(10).optional(),
});
/** The contact consent choice, as parsed. */
export type ContactConsentRequest = z.infer<typeof ContactConsentRequest>;

/** Money in one currency (an organisation may sell in several). */
export interface CurrencyAmount {
  currency: string;
  cents: number;
}

/**
 * Admin → Learners → Statistics (ADR 0023): what the organisation sold and how its learners do,
 * from its own bookings, enrolments, progress and certificates.
 */
export interface LearnerStats {
  /** The last 12 months, oldest first ("2026-10"). */
  months: { month: string; revenue: CurrencyAmount[]; bookings: number; newBuyers: number }[];
  /** All time, per currency: paid, the tax and discounts in it, refunded. */
  revenue: { currency: string; paidCents: number; taxCents: number; discountCents: number; refundedCents: number }[];
  bookings: number;
  buyers: number;
  /** Buyers with more than one paid booking. */
  returningBuyers: number;
  refunds: number;
  /** Checkouts started in the last 30 days and never paid. */
  abandoned30d: number;
  voucherRedemptions: number;
  /** Learners who worked in a course in the last 30 days. */
  activeLearners30d: number;
  /** Best sellers, by paid bookings. */
  products: { kind: "course" | "live" | "mentoring"; title: string; bookings: number; revenue: CurrencyAmount[] }[];
  /** Courses with learners: how many are enrolled and how many finished (got the certificate). */
  courses: { id: string; title: string; enrolled: number; completed: number }[];
}

/** One purchase of a learner, as the organisation sees it. */
export type LearnerOrder = Omit<MyPurchase, "organisation" | "document">;

/** One learner in detail: their purchases, courses, live sessions and certificates with the organisation. */
export interface LearnerDetail {
  learner: LearnerSummary;
  orders: LearnerOrder[];
  /** Courses they are enrolled in or worked in, with their progress. */
  courses: {
    id: string;
    title: string;
    percent: number;
    state: "active" | "done" | "archived";
    lastActivityAt: string | null;
  }[];
  live: {
    id: string;
    title: string;
    scheduledStart: string;
    status: "scheduled" | "live" | "ended" | "cancelled";
    attended: boolean;
  }[];
  // Mentoring stays between mentor and mentee (migrations/0050): only its purchases show, under orders.
  certificates: { courseId: string; courseTitle: string; issuedAt: string }[];
}

/** Where to open a purchase's invoice (Stripe's page with the PDF), else its card receipt. */
export interface PurchaseDocument {
  kind: "invoice" | "receipt";
  url: string;
}
