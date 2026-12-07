import type { CourseAccessState, KlarnaPayer, OrderView } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import { requireAdultForCourses, requirePurchase } from "../../policy/learner.js";
import * as catalog from "../catalog/repo.js";
import * as live from "../live/repo.js";
import { liveActor } from "../live/logistics-common.js";
import { listed } from "./catalogue.js";
import type { Commerce } from "./context.js";
import { liveItem, type Buyer, type Org } from "./items.js";
import { orgOfBuyer, recentOrders } from "./repo.js";
import { startCheckout } from "./start-checkout.js";

// What the signed-in person books, and what they and the organisation's admins see of it.

/**
 * A live session the person may book: one they can see, reached with its invite link, or one the
 * waitlist offers them a place in now.
 */
export async function liveBookingAccess(c: Commerce, user: Claims, id: string, invite?: string) {
  return withTenant(c.sql, { tenantId: user.tid }, async (tx) => {
    const current = await liveActor(tx, user),
      s = await live.getSession(tx, id, user.sub);
    const [offer] = s
      ? await tx`select 1 from live_waitlist where group_id=${s.seriesId ?? s.id} and user_id=${user.sub} and state='offered' and offered_until>now()`
      : [];
    const viaInvite = Boolean(s && invite && invite === s.inviteCode);
    if (
      !s ||
      s.invitees ||
      s.viewerRemoved ||
      !(viaInvite || offer || s.visibility === "public" || c.canSee(s, current))
    )
      throw notFound("live session");
    return { s, viaInvite: viaInvite || (!!offer && s.visibility !== "public") };
  });
}

/** A session booked by payment: a free one is registered for, and nobody books twice. */
export function requirePaidSession(s: live.SessionRecord) {
  if (s.priceCents === null) throw new HttpError(409, "free_session", "this session is free: register instead");
  if (s.viewerRegistered) throw new HttpError(409, "already_registered", "you are registered already");
}

/** A live session can still be booked: not ended or cancelled, a place left. */
export async function bookable(c: Commerce, o: Org, s: live.SessionRecord, buyerId: string) {
  await withTenant(c.sql, { tenantId: o.id }, async (tx) => {
    if (s.status === "ended") throw new HttpError(409, "ended", "this session has ended");
    if (s.status === "cancelled") throw new HttpError(409, "cancelled", "this session was cancelled");
    if (s.capacity !== null && (await live.placesTaken(tx, s.id, buyerId)) >= s.capacity)
      throw new HttpError(409, "full", "this session is fully booked");
  });
}

/** Where the payment page sends buyers back to: the session's public page (with its invite code). */
const eventPageUrl = (config: Config, o: Org, s: live.SessionRecord, viaInvite: boolean) =>
  `${config.webUrl}/o/${encodeURIComponent(o.slug)}/events/${s.id}${viaInvite ? `?invite=${s.inviteCode}` : ""}`;

/** Opens checkout for a paid session, after checking it can still be booked. */
export async function checkoutLiveSession(
  c: Commerce,
  o: Org,
  s: live.SessionRecord,
  buyer: Buyer,
  { viaInvite, ...opts }: { viaInvite: boolean; voucher?: string; klarna?: KlarnaPayer; waiver?: boolean },
) {
  await bookable(c, o, s, buyer.id);
  return startCheckout(c, o, liveItem(s), buyer, { back: eventPageUrl(c.config, o, s, viaInvite), ...opts });
}

/** A course of the public catalog. */
export async function listedCourseFor(sql: Sql, tenantId: string, id: string) {
  const [course] = await withTenant(sql, { tenantId }, (tx) => listed(tx, id));
  if (!course) throw notFound("course");
  return course;
}

/**
 * A paid course of the public catalog that the person may buy and doesn't have yet, with the
 * organisation it is bought from.
 */
export async function buyableCourse(sql: Sql, user: Claims, id: string) {
  await requirePurchase(sql, user);
  await requireAdultForCourses(sql, user);
  const course = await listedCourseFor(sql, user.tid, id);
  if (course.priceCents === null) throw new HttpError(409, "free_course", "this course is free: join it instead");
  const owned = await withTenant(sql, { tenantId: user.tid }, (tx) => catalog.canAccess(tx, id, user.sub));
  if (owned) throw new HttpError(409, "already_enrolled", "you already have this course");
  const [o] = await orgOfBuyer(sql, user);
  return { course: { ...course, priceCents: course.priceCents }, o };
}

/** Whether the person can open a course yet (the success page polls this while the payment confirms). */
export const courseAccessState = (sql: Sql, user: Claims, id: string) =>
  withTenant(sql, { tenantId: user.tid }, async (tx): Promise<CourseAccessState> => {
    const [c] = await tx<{ status: string; listedPublicly: boolean; priceCents: number | null; currency: string }[]>`
        select status, listed_publicly, price_cents, currency from courses where id = ${id}
      `;
    const access = c ? await catalog.canAccess(tx, id, user.sub) : false;
    if (!c || c.status !== "published" || (!access && !c.listedPublicly)) throw notFound("course");
    const [e] =
      await tx`select 1 from course_enrollments where course_id = ${id} and user_id = ${user.sub} and status = 'active'`;
    const [order] = await tx<{ status: OrderView["status"] }[]>`
        select status from orders where course_id = ${id} and user_id = ${user.sub} order by created_at desc limit 1
      `;
    return {
      access,
      enrolled: e !== undefined,
      priceCents: c.priceCents,
      currency: c.currency,
      order: order ? { status: order.status } : null,
    };
  });

/** The organisation's latest orders for Admin → Sales. */
export async function orderViews(sql: Sql, tenantId: string): Promise<OrderView[]> {
  const rows = await withTenant(sql, { tenantId }, (tx) => recentOrders(tx));
  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    paidAt: r.paidAt?.toISOString() ?? null,
    waiverAt: r.waiverAt?.toISOString() ?? null,
  }));
}
