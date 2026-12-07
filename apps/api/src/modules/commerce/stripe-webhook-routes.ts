import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant } from "../../db/client.js";
import { notFound } from "../../errors.js";
import { ownStripe } from "../../payments/settings.js";
import type { StripeEvent } from "../../payments/stripe.js";
import type { Commerce } from "./context.js";
import { applyStripeEvent } from "./stripe-events.js";
import { receiveStripeEvent, verifiedEvent } from "./stripe-webhook.js";

const TenantParams = z.object({ tenantId: z.uuid() });

/** Stripe's webhooks: the platform's account, the marketplace's connected accounts, and each organisation's own. */
export async function stripeWebhookRoutes(app: FastifyInstance, c: Commerce) {
  // Signatures cover the exact bytes Stripe sent: these routes get the raw body.
  await app.register(async (hook) => {
    hook.addContentTypeParser("application/json", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
    // The server-wide account (STRIPE_* settings).
    hook.post("/v1/payments/stripe/webhook", { bodyLimit: 512 * 1024 }, async (req, reply) => {
      if (!c.config.stripe) throw notFound("route");
      return receiveStripeEvent(c, req, reply, c.config.stripe.webhookSecret, "server");
    });
    // Connected accounts of the marketplace (ADR 0205): Stripe names the account in each event.
    hook.post("/v1/payments/stripe/connect-webhook", { bodyLimit: 512 * 1024 }, async (req, reply) => {
      const secret = c.config.stripe?.connectWebhookSecret;
      if (!secret) throw notFound("route");
      const event: StripeEvent & { account?: string } = verifiedEvent(req, secret);
      if (typeof event.account !== "string")
        return reply.send({ received: true, outcome: "not a connected account's event" });
      const outcome = await applyStripeEvent(c, event, { connected: event.account });
      req.log.info({ event: event.id, type: event.type, account: event.account, outcome }, "stripe connect webhook");
      return reply.send({ received: true, outcome });
    });
    // An organisation's own account.
    hook.post("/v1/payments/stripe/webhook/:tenantId", { bodyLimit: 512 * 1024 }, async (req, reply) => {
      const { tenantId } = TenantParams.parse(req.params);
      const [tenant] = await c.sql`select 1 from tenants where id = ${tenantId}`;
      // The organisation's own account, whichever way it sells now: orders taken with it still get confirmed.
      const stripe = tenant
        ? await withTenant(c.sql, { tenantId }, (tx) => ownStripe(tx, tenantId, c.keyring, c.config))
        : null;
      if (!stripe) throw notFound("route");
      return receiveStripeEvent(c, req, reply, stripe.webhookSecret, { tenantId });
    });
  });
}
