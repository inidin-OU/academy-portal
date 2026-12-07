/** Selling and buying: commerce with its payment read-back, purchases, course offers, learners and vouchers. */
import type { FastifyInstance } from "fastify";
import { learnerRoutes } from "../modules/commerce/learners.js";
import { courseOfferRoutes } from "../modules/commerce/offer-routes.js";
import { purchaseRoutes } from "../modules/commerce/purchases.js";
import { commerceRoutes, type ReadBackPayments } from "../modules/commerce/routes.js";
import { voucherRoutes } from "../modules/commerce/vouchers.js";
import type { AppContext } from "./context.js";

export async function registerCommerce(app: FastifyInstance, c: AppContext) {
  const { config, services, people } = c;
  const readBack: ReadBackPayments = {};
  await app.register(commerceRoutes, {
    ...people,
    redis: services.redis,
    keyring: services.keyring,
    kms: services.kms,
    readBack,
  });
  app.decorate("readBackPayments", () => readBack.run?.() ?? Promise.resolve());
  await app.register(purchaseRoutes, { sql: services.sql, keyring: services.keyring, config });
  await app.register(courseOfferRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    kms: services.kms,
    config,
    directory: services.directory,
    redis: services.redis,
    mailer: services.mailer,
  });
  await app.register(learnerRoutes, { sql: services.sql });
  await app.register(voucherRoutes, { sql: services.sql, mailer: services.mailer, config });
}
