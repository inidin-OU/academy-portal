import type { FastifyInstance } from "fastify";
import {
  CheckoutVoucherRequest,
  InvoicePaymentRequest,
  VoucherPreviewRequest,
  type VoucherPreview,
} from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { forbidden, HttpError, parseBody } from "../../errors.js";
import { accountIdOf } from "../../auth/accounts.js";
import { limit } from "../../auth/ratelimit.js";
import { audit } from "../../compliance/audit.js";
import { requireAdultForCourses } from "../../policy/learner.js";
import { buyableCourse, courseAccessState, listedCourseFor } from "./bookings.js";
import type { Commerce } from "./context.js";
import { enroll } from "./fulfilment.js";
import { startInvoice } from "./invoice-booking.js";
import { asBuyer } from "./items.js";
import { IdParams } from "./schemas.js";
import { startCheckout } from "./start-checkout.js";
import { previewVoucher } from "./voucher-preview.js";

/** Signed-in people join, buy and book courses of the public catalog, and check vouchers first. */
export function courseCheckoutRoutes(app: FastifyInstance, c: Commerce) {
  const authed = { preHandler: [app.authenticate] };

  /** Joins a free course from the public catalog. */
  app.post("/v1/courses/:id/enroll", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    // Free learners say they are 18 or older first (ADR 0304).
    await requireAdultForCourses(c.sql, user);
    const course = await listedCourseFor(c.sql, user.tid, id);
    if (course.priceCents !== null) throw new HttpError(402, "payment_required", "this course has to be bought first");
    await withTenant(c.sql, { tenantId: user.tid }, async (tx) => {
      await enroll(tx, user.tid, id, user.sub, "registration");
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "course.registered", target: `course:${id}` });
    });
    return { ok: true };
  });

  /** Starts buying a course from the public catalog. */
  app.post("/v1/courses/:id/checkout", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { voucher, klarna, waiver, waiverAcknowledged } = parseBody(CheckoutVoucherRequest, req.body ?? {});
    const user = req.user;
    const { course, o } = await buyableCourse(c.sql, user, id);
    const checkoutUrl = await startCheckout(c, o!, course, asBuyer(user, o!), {
      voucher,
      klarna,
      waiver,
      waiverAcknowledged,
    });
    return { checkoutUrl };
  });

  /** A course on invoice. */
  app.post("/v1/courses/:id/invoice", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(InvoicePaymentRequest, req.body);
    const user = req.user;
    const { course, o } = await buyableCourse(c.sql, user, id);
    return startInvoice(c, o!, { kind: "course", ...course }, asBuyer(user, o!), {
      billing: body.billing,
      voucher: body.voucher,
      waiver: body.waiver,
      waiverAcknowledged: body.waiverAcknowledged,
    });
  });

  /**
   * A voucher checked before buying (ADR 0286): what it takes off this item and what is left to pay,
   * with the checkout's own checks and error codes (voucherFor, platformVoucherFor) and nothing
   * more: no listing, nothing about other vouchers. Signed in, 20 tries an hour per account.
   */
  app.post("/v1/vouchers/preview", { preHandler: [app.authenticateAccount] }, async (req): Promise<VoucherPreview> => {
    if (req.user.via) throw forbidden();
    const user = req.user;
    const accountId = await accountIdOf(c.sql, user);
    await limit(c.redis, `voucher-preview:${accountId ?? user.sub}`, 20, 3600);
    return previewVoucher(c, user, accountId, parseBody(VoucherPreviewRequest, req.body));
  });

  /** Whether the person can open a course yet (the success page polls this while the payment confirms). */
  app.get("/v1/courses/:id/access", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    return courseAccessState(c.sql, req.user, id);
  });
}
