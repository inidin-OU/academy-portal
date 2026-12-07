/**
 * What Mollie calls, and what reads back when it doesn't: its webhook (it names only the payment) and the
 * five-minute sweep of payments still open. No sign-in on these.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { HttpError, notFound } from "../../../errors.js";
import { isLocked } from "../../../ops/maintenance.js";
import { accessTokenOf } from "../../../payments/marketplace-mollie.js";
import { getPayment } from "../../../payments/mollie.js";
import type { MollieContext, PaidOrder } from "./common.js";
import type { paymentBooking } from "./booking.js";

type ApplyPayment = ReturnType<typeof paymentBooking>;

/** Platform: Mollie's webhook, in its own scope for Mollie's form-encoded body. */
export function registerMollieWebhook(app: FastifyInstance, ctx: MollieContext, applyPayment: ApplyPayment) {
  const { deps, sql, config } = ctx;
  app.register(async (hook) => {
    hook.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: 4096 },
      (_req, body, done) => {
        done(null, Object.fromEntries(new URLSearchParams(String(body))));
      },
    );
    hook.post("/v1/payments/mollie/webhook/:orderId", async (req, reply) => {
      const { orderId } = z.object({ orderId: z.uuid() }).parse(req.params);
      const { id } = z.object({ id: z.string().regex(/^tr_[A-Za-z0-9]+$/) }).parse(req.body ?? {});
      const mollie = config.mollie;
      if (!mollie) throw notFound("route");
      const [o] = await sql<
        (PaidOrder & { email: string | null; status: string; agency: boolean; amountCents: number })[]
      >`
        select id, tenant_id, course_id, live_session_id, mentoring_package_id, user_id, customer_email as email, status, amount_cents,
          mollie_organization is not null as agency
        from orders where id = ${orderId} and mollie_payment_id = ${id} and payment_provider = 'mollie'`;
      // Not ours: answered like a success, so Mollie doesn't keep trying.
      if (!o) return reply.send({ received: true, outcome: "unknown order" });
      let token: string, payment: Record<string, any>;
      try {
        token = o.agency ? await accessTokenOf(deps, o.tenantId) : mollie.apiKey;
        payment = await getPayment(mollie, token, id, o.agency && mollie.testmode);
      } catch (err) {
        req.log.warn({ err, order: o.id }, "mollie payment not read");
        throw new HttpError(502, "payment_provider", "the payment could not be read from Mollie");
      }
      if (payment.metadata?.academy_order && payment.metadata.academy_order !== o.id)
        return reply.send({ received: true, outcome: "unknown order" });
      const outcome = await applyPayment(o, payment, token);
      req.log.info({ order: o.id, payment: id, outcome }, "mollie webhook");
      return reply.send({ received: true, outcome });
    });
  });
}

/** Starts the sweep every five minutes (stopped when the app closes); returns one sweep for callers that run it. */
export function scheduleMollieSweep(app: FastifyInstance, ctx: MollieContext, applyPayment: ApplyPayment) {
  const { deps, sql, config } = ctx;

  /**
   * Reads back payments still open after a few minutes, in case a webhook got lost: after its call at
   * four hours Mollie tries only once more, a day later. A maintenance lock answers its webhooks with
   * 503 (ADR 0284), so a payment made just before one would otherwise wait that long. Rests during
   * the lock itself, when nothing may be written.
   */
  async function sweep(): Promise<void> {
    const mollie = config.mollie;
    if (!mollie || (app.maintenance && isLocked(await app.maintenance.state()))) return;
    const open = await sql<
      (PaidOrder & { email: string | null; status: string; agency: boolean; amountCents: number; paymentId: string })[]
    >`
      select id, tenant_id, course_id, live_session_id, mentoring_package_id, user_id, customer_email as email, status, amount_cents,
        mollie_organization is not null as agency, mollie_payment_id as payment_id
      from orders where payment_provider = 'mollie' and mollie_payment_id is not null and status = 'pending'
        and created_at < now() - interval '3 minutes' and created_at > now() - interval '2 days' limit 50`;
    for (const o of open) {
      try {
        const token = o.agency ? await accessTokenOf(deps, o.tenantId) : mollie.apiKey;
        const payment = await getPayment(mollie, token, o.paymentId, o.agency && mollie.testmode);
        if (payment.metadata?.academy_order && payment.metadata.academy_order !== o.id) continue;
        const outcome = await applyPayment(o, payment, token);
        if (payment.status !== "open")
          app.log.info({ order: o.id, payment: o.paymentId, outcome }, "mollie payment read back");
      } catch (err) {
        app.log.warn({ err, order: o.id }, "mollie payment not read back");
      }
    }
  }
  let sweeping: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (!sweeping)
      sweeping = sweep()
        .catch((err: unknown) => app.log.error({ err }, "mollie sweep failed"))
        .finally(() => {
          sweeping = undefined;
        });
  }, 5 * 60_000);
  timer.unref();
  app.addHook("onClose", async () => clearInterval(timer));
  return sweep;
}
