import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  OrderCourseFeaturesRequest,
  OrderCourseRequest,
  RedeemVoucherRequest,
  type CourseFeatureOrderView,
  type CourseFeaturesView,
  type CourseOfferView,
  type CourseOrderView,
} from "@academy/contracts";
import type { Config } from "../../config.js";
import type { PlatformKms } from "../../crypto/kms.js";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import type { Sql } from "../../db/client.js";
import { forbidden, parseBody } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import { asPerson } from "../../companion/memory.js";
import { courseFeatures, featureOrdersOf, orderFeatures } from "../../companion/features.js";
import { offerFor, ordersOf, placeOrder, startOrder, withOrderSteps } from "../../companion/orders.js";
import { accountIdOf } from "../../auth/accounts.js";
import { requireAdultForCourses } from "../../policy/learner.js";
import { redeemPointsVoucher } from "../../payments/platform-vouchers.js";
import { isConsumer } from "../terminations/withdrawable.js";

const IdParams = z.object({ id: z.uuid() });

/**
 * Courses on request from the companion (ADR 0148): what can be offered, ordering for a confirmed
 * wish and the person's orders. Following and approving the course run itself goes through the
 * factory's own routes for the owner (/v1/me/course-runs, ADR 0147). The features of a course the
 * person owns (ADR 0437): what they have and adding more, and points from a free voucher.
 */
export async function companionOrderRoutes(
  app: FastifyInstance,
  deps: { sql: Sql; personKeys: PersonKeyring; kms: PlatformKms; config: Config },
) {
  const { sql, personKeys, config } = deps;
  const authed = { preHandler: [app.authenticateCompanion] };
  const account = { preHandler: [app.authenticateAccount] };
  const localeOf = async (user: Claims) =>
    (await sql<{ locale: string | null }[]>`select locale from users where id = ${user.sub}`)[0]?.locale ?? "en";

  app.get("/v1/companion/offer", authed, async (req): Promise<CourseOfferView> => {
    const { accountId: _a, ...offer } = await offerFor(sql, config, req.user);
    return offer;
  });

  app.post(
    "/v1/companion/orders",
    authed,
    async (req, reply): Promise<{ orderId: string; checkoutUrl: string | null }> => {
      const body = parseBody(OrderCourseRequest, req.body);
      const user = req.user;
      // A course made for the person: free learners say they are 18 or older first (ADR 0304).
      await requireAdultForCourses(sql, user);
      const placed = await placeOrder({ sql, config }, user, body, await localeOf(user));
      // Paid in points: the run starts now; paid with money, once Stripe says so.
      if (!placed.checkoutUrl)
        await startOrder({ sql, keys: personKeys, kms: deps.kms, config, log: req.log }, placed.orderId);
      return reply.status(201).send(placed);
    },
  );

  /** The person's orders, and their later purchases of features, with the withdrawal each still allows (ADR 0277). */
  app.get(
    "/v1/companion/orders",
    authed,
    async (req): Promise<{ orders: CourseOrderView[]; features: CourseFeatureOrderView[] }> => {
      const person = { tenantId: req.user.tid, userId: req.user.sub };
      const orders = await withOrderSteps(sql, await asPerson(sql, person, (tx) => ordersOf(tx, personKeys, person)));
      const accountId = await accountIdOf(sql, req.user);
      // The withdrawal button is for consumers (ADR 0281), like the declaration it opens.
      const consumer = !!accountId && (await isConsumer(sql, accountId));
      const features = accountId ? await featureOrdersOf(sql, accountId, consumer) : [];
      return { orders: consumer ? orders : orders.map((o) => ({ ...o, withdrawableUntil: null })), features };
    },
  );

  // ── Features of a course the person owns (ADR 0437) ──

  app.get("/v1/me/courses/:id/features", account, async (req): Promise<CourseFeaturesView> => {
    const { id } = parseBody(IdParams, req.params);
    return courseFeatures(sql, config, await accountIdOf(sql, req.user), id);
  });

  app.post(
    "/v1/me/courses/:id/features",
    account,
    async (req, reply): Promise<{ orderId: string; checkoutUrl: string | null }> => {
      const { id } = parseBody(IdParams, req.params);
      const body = parseBody(OrderCourseFeaturesRequest, req.body);
      const accountId = await accountIdOf(sql, req.user);
      if (!accountId) throw forbidden();
      const placed = await orderFeatures(
        { sql, config },
        { accountId, email: req.user.email },
        id,
        body,
        await localeOf(req.user),
      );
      return reply.status(201).send(placed);
    },
  );

  /** Points from a free platform voucher (ADR 0437): they last the voucher's days. */
  app.post("/v1/me/points/voucher", account, async (req): Promise<{ points: number; expiresAt: string }> => {
    const { code } = parseBody(RedeemVoucherRequest, req.body);
    const accountId = await accountIdOf(sql, req.user);
    if (!accountId) throw forbidden();
    return redeemPointsVoucher(sql, accountId, code);
  });
}
