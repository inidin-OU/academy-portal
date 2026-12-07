import type { VoucherPreview, VoucherPreviewItem, VoucherPreviewRequest } from "@academy/contracts";
import { withTenant, type Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import { premiumSettings } from "../../premium/subscriptions.js";
import { platformVoucherFor } from "../../payments/platform-vouchers.js";
import { offerFor } from "../../companion/orders.js";
import { liveBookingAccess } from "./bookings.js";
import { listed } from "./catalogue.js";
import type { Commerce } from "./context.js";
import { voucherFor } from "./vouchers.js";

/** An item an organisation sells: a course, a live session, a mentoring package or a course offer. */
type ShopItem = Extract<VoucherPreviewItem, { id: string }>;
type ItemPrice = { priceCents: number; currency: string; recurring: boolean };

const result = (priceCents: number, currency: string, discountCents: number): VoucherPreview => ({
  priceCents,
  discountCents,
  totalCents: priceCents - discountCents,
  currency,
});

/** Pro, bought by a free learner's own account. */
async function premiumPreview(c: Commerce, accountId: string | null, code: string, interval: "month" | "year") {
  const [a] = accountId
    ? await c.sql<{ tenantId: string | null }[]>`select tenant_id from accounts where id = ${accountId}`
    : [];
  if (!a || a.tenantId !== null)
    throw new HttpError(403, "premium_not_eligible", "members of an organisation get these functions from it");
  const settings = await premiumSettings(c.sql, c.config);
  const amount = interval === "month" ? settings.monthCents : settings.yearCents;
  if (!amount) throw new HttpError(409, "premium_unavailable", "Pro can't be bought at the moment");
  const v = await platformVoucherFor(c.sql, code, {
    kind: "premium",
    amountCents: amount,
    currency: settings.currency,
    customer: { accountId, tenantId: null },
  });
  return result(amount, settings.currency, v.discountCents);
}

/** A course on request from the companion: only one paid with money takes a voucher (placeOrder). */
async function courseRequestPreview(c: Commerce, user: Claims, code: string, size: string) {
  const offer = await offerFor(c.sql, c.config, user);
  const chosen = offer.sizes.find((s) => s.size === size);
  if (!chosen || !offer.accountId || (offer.pay !== "money" && !(offer.pay === "points" && offer.money)))
    throw new HttpError(
      403,
      offer.reason === "unavailable" ? "orders_unavailable" : "requests_off",
      "courses on request aren't offered here",
    );
  const v = await platformVoucherFor(c.sql, code, {
    kind: "course_request",
    amountCents: chosen.cents,
    currency: "eur",
    customer: { accountId: offer.accountId, tenantId: null },
  });
  return result(chosen.cents, "eur", v.discountCents);
}

/** The price of a paid course, package or published offer of the organisation; null for anything else. */
async function priceOf(tx: Tx, item: ShopItem): Promise<ItemPrice | null> {
  if (item.kind === "course") {
    const [c] = await listed(tx, item.id);
    return c && c.priceCents !== null ? { priceCents: c.priceCents, currency: c.currency, recurring: false } : null;
  }
  if (item.kind === "mentoring") {
    const [p] = await tx<
      { priceCents: number | null; currency: string }[]
    >`select price_cents, currency from mentoring_packages where id = ${item.id} and active`;
    return p && p.priceCents !== null ? { priceCents: p.priceCents, currency: p.currency, recurring: false } : null;
  }
  if (item.kind === "offer") {
    const [o] = await tx<
      { snapshot: { amountCents: number; currency: string; interval: string } }[]
    >`select snapshot from course_offers where id = ${item.id} and status = 'published'`;
    return o
      ? {
          priceCents: o.snapshot.amountCents,
          currency: o.snapshot.currency,
          recurring: o.snapshot.interval !== "once",
        }
      : null;
  }
  return null;
}

const missing = (kind: ShopItem["kind"]) =>
  kind === "offer" ? "offer" : kind === "live" ? "live session" : kind === "mentoring" ? "package" : "course";

/** One of the organisation's items, found as its checkout finds it. */
async function shopPreview(c: Commerce, user: Claims, code: string, item: ShopItem) {
  const priced = await withTenant(c.sql, { tenantId: user.tid }, (tx) => priceOf(tx, item));
  // A live session as its checkout finds it: only one the person may book.
  const found =
    item.kind === "live"
      ? await liveBookingAccess(c, user, item.id).then(({ s }) =>
          s.priceCents === null ? null : { priceCents: s.priceCents, currency: s.currency, recurring: false },
        )
      : priced;
  if (!found) throw notFound(missing(item.kind));
  const v = await withTenant(c.sql, { tenantId: user.tid }, (tx) =>
    voucherFor(tx, code, { kind: item.kind, id: item.id, ...found }, user.sub),
  );
  return result(found.priceCents, found.currency, v.discountCents);
}

/**
 * A voucher checked before buying (ADR 0286): what it takes off this item and what is left to pay,
 * with the checkout's own checks and error codes (voucherFor, platformVoucherFor) and nothing
 * more: no listing, nothing about other vouchers.
 */
export async function previewVoucher(
  c: Commerce,
  user: Claims,
  accountId: string | null,
  { code, item }: VoucherPreviewRequest,
): Promise<VoucherPreview> {
  if (item.kind === "premium") return premiumPreview(c, accountId, code, item.interval);
  // Everything else is bought inside an organisation's session.
  if (!user.tid || user.kind === "account")
    throw new HttpError(403, "no_organisation", "switch to an organisation first");
  if (item.kind === "course_request") return courseRequestPreview(c, user, code, item.size);
  return shopPreview(c, user, code, item);
}
