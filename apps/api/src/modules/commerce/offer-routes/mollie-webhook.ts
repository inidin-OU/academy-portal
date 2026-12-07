/** Mollie's webhook for a course purchase, in its own scope because it parses form bodies. */
import { z } from "zod";
import { withTenant } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { refreshPurchase } from "../offers.js";
import type { OfferRoutesContext } from "./shared.js";

/** Registers the unauthenticated webhook Mollie calls for a course purchase. */
export function registerOfferMollieWebhook(ctx: OfferRoutesContext) {
  const { app, deps, sql } = ctx;
  // Mollie's webhook for a course purchase (ADR 0270): it names a payment only; the purchase is read back from Mollie.
  app.register(async (hook) => {
    hook.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: 4096 },
      (_req, body, done) => {
        done(null, Object.fromEntries(new URLSearchParams(String(body))));
      },
    );
    hook.post("/v1/payments/mollie/offer-webhook/:tenantId/:purchaseId", async (req, reply) => {
      const { tenantId, purchaseId } = z.object({ tenantId: z.uuid(), purchaseId: z.uuid() }).parse(req.params);
      z.object({ id: z.string().regex(/^tr_[A-Za-z0-9]+$/) }).parse(req.body ?? {});
      const [p] = await withTenant(
        sql,
        { tenantId },
        (tx) =>
          tx<
            { id: string }[]
          >`select id from course_offer_purchases where id = ${purchaseId} and payment_provider = 'mollie'`,
      );
      // Not ours: answered like a success, so Mollie doesn't keep trying.
      if (!p) return reply.send({ received: true, outcome: "unknown purchase" });
      try {
        await refreshPurchase(deps, tenantId, purchaseId);
      } catch (err) {
        req.log.warn({ err, purchase: purchaseId }, "mollie course purchase not read");
        throw new HttpError(502, "payment_provider", "the purchase could not be read from Mollie");
      }
      return reply.send({ received: true, outcome: "course offer reconciled" });
    });
  });
}
