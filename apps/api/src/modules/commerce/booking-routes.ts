import type { FastifyInstance } from "fastify";
import { CheckoutVoucherRequest, InvoicePaymentRequest, type PaymentOptions } from "@academy/contracts";
import { parseBody } from "../../errors.js";
import { requirePurchase } from "../../policy/learner.js";
import { bookable, checkoutLiveSession, liveBookingAccess, requirePaidSession } from "./bookings.js";
import type { Commerce } from "./context.js";
import { startInvoice } from "./invoice-booking.js";
import { asBuyer, liveItem, paidPackageItem } from "./items.js";
import { activeRegistration, bookablePackage, orgOfBuyer } from "./repo.js";
import { CheckoutBody, IdParams } from "./schemas.js";
import { paymentOptions } from "./selling.js";
import { startCheckout } from "./start-checkout.js";

/** Checkout and invoices for mentoring packages and live sessions, and how the person can pay. */
export function bookingRoutes(app: FastifyInstance, c: Commerce) {
  const authed = { preHandler: [app.authenticate] };

  /** A paid mentoring package: the appointments go to the workspace once the payment is confirmed. */
  app.post("/v1/mentoring/packages/:id/checkout", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { voucher, klarna, waiver } = parseBody(CheckoutVoucherRequest, req.body ?? {});
    const user = req.user;
    await requirePurchase(c.sql, user);
    const [o] = await orgOfBuyer(c.sql, user);
    const item = paidPackageItem(await bookablePackage(c.sql, user.tid, id), user.sub);
    return {
      checkoutUrl: await startCheckout(c, o!, item, asBuyer(user, o!), {
        back: `${c.config.webUrl}/mentoring`,
        voucher,
        klarna,
        waiver,
      }),
    };
  });

  /** How the signed-in person can pay this organisation (the web app offers payment on invoice when there is one). */
  app.get("/v1/payments/options", authed, async (req): Promise<PaymentOptions> => paymentOptions(c, req.user.tid));

  /** A mentoring package on invoice: the appointments come on booking or on payment. */
  app.post("/v1/mentoring/packages/:id/invoice", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(InvoicePaymentRequest, req.body);
    const user = req.user;
    await requirePurchase(c.sql, user);
    const [o] = await orgOfBuyer(c.sql, user);
    const item = paidPackageItem(await bookablePackage(c.sql, user.tid, id), user.sub);
    return startInvoice(c, o!, item, asBuyer(user, o!), {
      billing: body.billing,
      voucher: body.voucher,
      waiver: body.waiver,
    });
  });

  /** A paid session on invoice. */
  app.post("/v1/live-sessions/:id/invoice", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(InvoicePaymentRequest, req.body);
    const user = req.user;
    await requirePurchase(c.sql, user);
    const [o] = await orgOfBuyer(c.sql, user);
    const { s } = await liveBookingAccess(c, user, id, body.invite);
    requirePaidSession(s);
    await bookable(c, o!, s, user.sub);
    return startInvoice(c, o!, liveItem(s), asBuyer(user, o!), {
      billing: body.billing,
      voucher: body.voucher,
      waiver: body.waiver,
    });
  });

  /** Signed-in people book a paid session; registered once the payment is confirmed. */
  app.post("/v1/live-sessions/:id/checkout", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { invite, voucher, klarna, waiver } = parseBody(CheckoutBody, req.body ?? {});
    const user = req.user;
    await requirePurchase(c.sql, user);
    const [o] = await orgOfBuyer(c.sql, user);
    const { s, viaInvite } = await liveBookingAccess(c, user, id, invite);
    requirePaidSession(s);
    return {
      checkoutUrl: await checkoutLiveSession(c, o!, s, asBuyer(user, o!), { viaInvite, voucher, klarna, waiver }),
    };
  });

  /** Whether one is registered yet (the page polls this while the payment confirms). */
  app.get("/v1/live-sessions/:id/registration", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    return { registered: await activeRegistration(c.sql, req.user.tid, id, req.user.sub) };
  });
}
