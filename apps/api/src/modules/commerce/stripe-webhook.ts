import type { FastifyReply, FastifyRequest } from "fastify";
import { HttpError } from "../../errors.js";
import { recordPlatformPayment } from "../../finance/ledger.js";
import { verifyWebhook, type StripeEvent } from "../../payments/stripe.js";
import type { Commerce } from "./context.js";
import { applyStripeEvent } from "./stripe-events.js";

/** The event Stripe sent, checked against the exact bytes and the account's signing secret. */
export function verifiedEvent(req: FastifyRequest, secret: string): StripeEvent {
  try {
    return verifyWebhook(req.body as Buffer, req.headers["stripe-signature"] as string | undefined, secret);
  } catch (err) {
    throw new HttpError(400, "invalid_signature", err instanceof Error ? err.message : "invalid webhook");
  }
}

/** Receives an event of the platform's account or an organisation's own, and answers with its outcome. */
export async function receiveStripeEvent(
  c: Commerce,
  req: FastifyRequest,
  reply: FastifyReply,
  secret: string,
  scope: { tenantId: string } | "server",
) {
  const event = verifiedEvent(req, secret);
  let outcome: string;
  try {
    outcome = await applyStripeEvent(c, event, scope);
  } finally {
    // The platform's own account keeps its books (Admin console → Finanzen, ADR 0152), even when applying failed; a failure there never fails the webhook.
    if (scope === "server")
      await recordPlatformPayment(c.sql, event).catch((err) =>
        req.log.error({ err, event: event.id }, "platform payment not recorded"),
      );
  }
  req.log.info({ event: event.id, type: event.type, outcome }, "stripe webhook");
  return reply.send({ received: true, outcome });
}
