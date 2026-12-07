/** Buying a course offer: the purchase is started, its texts recorded, then the provider's checkout is opened. */
import { CourseOfferCheckout } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { limit } from "../../../auth/ratelimit.js";
import { requirePurchase } from "../../../policy/learner.js";
import { accountOfUser, recordAcceptance } from "../../../legal/acceptances.js";
import { merchant, refreshPurchase, type PurchaseRow } from "../offers.js";
import { ensureMollieCheckout } from "../offers-mollie.js";
import { contentStatements, organisationConfirmations } from "../withdrawal-confirmations.js";
import { Id, actor, type OfferRoutesContext } from "./shared.js";
import { startPurchase } from "./checkout-start.js";

/** Registers the checkout of a course offer for the signed-in user. */
export function registerOfferCheckoutRoute(ctx: OfferRoutesContext) {
  const { app, deps, sql, signed } = ctx;
  app.post("/v1/course-offers/:id/checkout", signed, async (req) => {
    const { id } = Id.parse(req.params);
    const { voucher: code, waiver, waiverAcknowledged } = parseBody(CourseOfferCheckout, req.body ?? {});
    // Digital content: access starts at once and the right of withdrawal ends with it (ADR 0254),
    // in two separate statements where the organisation's seat or choice asks for them (ADR 0285).
    const twoStep = contentStatements((await organisationConfirmations(sql, req.user.tid)).apply, {
      waiver,
      waiverAcknowledged,
    });
    await limit(deps.redis, `offer-checkout:${req.user.tid}:${req.user.sub}`, 20, 3600);
    await requirePurchase(sql, req.user);
    // Lock ordering: user, offer, purchase. This also serializes account erasure with new checkouts.
    const purchaseId = await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      startPurchase(tx, { ctx, req, id, code, twoStep }),
    );
    // Which versions of the texts applied (ADR 0286): an offer is always the organisation's own sale. A reopened
    // checkout keeps its first record.
    const [bought] = await sql<{ title: string; locale: string | null }[]>`
      select o.snapshot->>'title' as title, u.locale from course_offers o join users u on u.id = ${req.user.sub} where o.id = ${id}`;
    await recordAcceptance(sql, {
      accountId: await accountOfUser(sql, req.user.sub),
      kind: "course_offer_purchase",
      refId: purchaseId,
      title: bought?.title ?? "",
      seller: { tenantId: req.user.tid, resale: false },
      locale: bought?.locale ?? null,
      webUrl: deps.config.webUrl,
    });
    try {
      const opened = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
        await actor(tx, req);
        const [p] = await tx<
          PurchaseRow[]
        >`select * from course_offer_purchases where id = ${purchaseId} and user_id = ${req.user.sub} for update`;
        if (!p) throw notFound("purchase");
        if (p.paymentProvider === "mollie") await ensureMollieCheckout(tx, deps, p);
        else {
          const { ensureCheckout } = await import("../offers.js");
          await ensureCheckout(tx, p, await merchant(tx, req.user.tid, deps, p));
        }
        return { checkoutUrl: p.checkoutUrl, free: p.checkoutId?.startsWith("free-") ?? false };
      });
      // Nothing to pay with Mollie (a voucher for all of a bundle): active at once, with its invoice of 0.
      if (opened.free) await refreshPurchase(deps, req.user.tid, purchaseId);
      return { checkoutUrl: opened.checkoutUrl, purchaseId };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      // Keep the durable request: an uncertain timeout must not create a second paid subscription.
      throw new HttpError(502, "payment_provider", "checkout could not be opened; retry the same offer");
    }
  });
}
