import { withdrawalWaiverFor, type WithdrawalWaiver } from "@academy/contracts";
import { HttpError, notFound } from "../../errors.js";
import type * as live from "../live/repo.js";
import { contentStatements } from "./withdrawal-confirmations.js";

/** The organisation an order is placed with. */
export interface Org {
  id: string;
  slug: string;
  name: string;
}

/** What an order is for; a live session with its start, which decides its waiver. */
export type Item = {
  kind: "course" | "live" | "mentoring";
  id: string;
  title: string;
  summary: string;
  priceCents: number;
  currency: string;
  startsAt?: Date;
};

/** The buyer of an order: the signed-in person, with the language of their mails and pages. */
export interface Buyer {
  id: string;
  email: string;
  locale: string | null;
}

/** The buyer of an order placed by the signed-in person in the organisation of their session. */
export const asBuyer = (user: { sub: string; email: string }, o: { locale: string | null }): Buyer => ({
  id: user.sub,
  email: user.email,
  locale: o.locale,
});

/**
 * The waiver of the right of withdrawal a purchase needs (ADR 0254), checked before anything is
 * booked: given now, or none needed (a live session after the 14 days).
 */
export function waiverOf(
  item: Pick<Item, "kind" | "startsAt">,
  given: boolean | undefined,
  twoStep = false,
  acknowledged?: boolean,
): { at: Date | null; kind: WithdrawalWaiver | null; twoStep: boolean } {
  const kind = withdrawalWaiverFor(item.kind, item.startsAt);
  // Digital content, where two confirmations apply (ADR 0285): the consent and the acknowledgement, both.
  if (kind === "content")
    return {
      at: new Date(),
      kind,
      twoStep: contentStatements(twoStep, { waiver: given, waiverAcknowledged: acknowledged }),
    };
  if (kind && !given)
    throw new HttpError(400, "waiver_required", "ask for the service to start within the withdrawal period");
  return kind ? { at: new Date(), kind, twoStep: false } : { at: null, kind: null, twoStep: false };
}
export type Waiver = ReturnType<typeof waiverOf>;

/** Why the marketplace refuses (ADR 0260, 0267): the Terms not accepted, or selling there suspended by the platform. */
export const marketplaceRefused = (block: "terms_required" | "marketplace_suspended") =>
  block === "terms_required"
    ? new HttpError(
        409,
        "terms_required",
        "a global administrator accepts the Terms for Organisations first (Admin → Organisation → Contracts)",
      )
    : new HttpError(
        409,
        "marketplace_suspended",
        "the platform has suspended this organisation's selling through the marketplace; its reasons are under Admin → Organisation → Contracts",
      );

/** An order as the steps that give and take back what it was for read it. */
export interface PaidOrder {
  id: string;
  tenantId: string;
  courseId: string | null;
  liveSessionId: string | null;
  mentoringPackageId: string | null;
  userId: string | null;
}

/** Which item an order is for: one of the three is set. */
export type OrderIds = Pick<PaidOrder, "courseId" | "liveSessionId" | "mentoringPackageId">;

/** What an order was for, for the audit log. */
export const orderItem = (o: OrderIds) =>
  o.courseId
    ? { courseId: o.courseId }
    : o.liveSessionId
      ? { liveSessionId: o.liveSessionId }
      : { mentoringPackageId: o.mentoringPackageId };

/** A paid live session as an order's item. */
export const liveItem = (s: live.SessionRecord): Item => ({
  kind: "live",
  id: s.id,
  title: s.title,
  summary: s.description.slice(0, 500),
  priceCents: s.priceCents!,
  currency: s.currency,
  startsAt: s.scheduledStart,
});

/** A mentoring package as checkout reads it. */
export interface PackageRow {
  id: string;
  mentorId: string;
  title: string;
  description: string;
  priceCents: number | null;
  currency: string;
  mentorName: string;
}

/** A paid package someone else offers, as an order's item; a missing, own or free one is refused. */
export function paidPackageItem(p: PackageRow | undefined, buyerId: string): Item {
  if (!p) throw notFound("package");
  if (p.mentorId === buyerId) throw new HttpError(400, "own_package", "you cannot book yourself");
  if (p.priceCents === null) throw new HttpError(409, "free_package", "this package is free: take it instead");
  return {
    kind: "mentoring",
    id: p.id,
    title: `${p.title} · ${p.mentorName}`,
    summary: p.description.slice(0, 500),
    priceCents: p.priceCents,
    currency: p.currency,
  };
}
