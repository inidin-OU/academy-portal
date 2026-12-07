/**
 * What Mangopay calls, and what reads back when it doesn't: its webhooks (GET with the event type and the
 * object's id, not signed) and the five-minute sweep of open pay-ins and bank wires. No sign-in on these.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { HttpError, notFound } from "../../../errors.js";
import { isLocked } from "../../../ops/maintenance.js";
import { applyWire } from "../../../payments/marketplace-mangopay.js";
import { getPayin } from "../../../payments/mangopay.js";
import { ORDER_COLUMNS, type MangopayContext, type Order } from "./common.js";
import type { payinBooking, webhookHandler } from "./booking.js";

/** Platform: Mangopay's webhooks (GET with the event type and the object's id). */
export function registerMangopayWebhook(
  app: FastifyInstance,
  ctx: MangopayContext,
  handle: ReturnType<typeof webhookHandler>,
) {
  const { config } = ctx;
  app.get("/v1/payments/mangopay/webhook", async (req, reply) => {
    const q = z
      .object({
        EventType: z.string().regex(/^[A-Z_]{3,80}$/),
        RessourceId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
        Date: z.string().optional(),
      })
      .parse(req.query);
    if (!config.mangopay) throw notFound("route");
    try {
      const outcome = await handle(q.EventType, q.RessourceId);
      req.log.info({ event: q.EventType, id: q.RessourceId, outcome }, "mangopay webhook");
      return reply.send({ received: true, outcome });
    } catch (err) {
      // Mangopay calls again later (every ten minutes for the first hour).
      req.log.warn({ err, event: q.EventType, id: q.RessourceId }, "mangopay webhook not handled");
      throw new HttpError(502, "payment_provider", "the object could not be read from Mangopay");
    }
  });
}

/** Starts the sweep every five minutes (stopped when the app closes); returns one sweep for callers that run it. */
export function scheduleMangopaySweep(
  app: FastifyInstance,
  ctx: MangopayContext,
  applyPayin: ReturnType<typeof payinBooking>["applyPayin"],
) {
  const { sql, config } = ctx;

  /** Reads back pay-ins still open after a few minutes and bank wires still underway, in case a webhook got lost. */
  async function sweep(): Promise<void> {
    const mangopay = config.mangopay;
    // Rests during a maintenance lock, when nothing may be written (ADR 0284); catches up after it.
    if (!mangopay || (app.maintenance && isLocked(await app.maintenance.state()))) return;
    const open = await sql<Order[]>`select ${ORDER_COLUMNS(sql)} from orders
      where payment_provider = 'mangopay' and mangopay_payin_id is not null and status = 'pending'
        and created_at < now() - interval '3 minutes' and created_at > now() - interval '2 days' limit 50`;
    for (const o of open)
      await getPayin(mangopay, o.payinId)
        .then((p) => applyPayin(o, p))
        .catch((err: unknown) => app.log.warn({ err, order: o.id }, "mangopay pay-in not read"));
    const wires = await sql<{ id: string }[]>`select mangopay_id as id from marketplace_mangopay_moves
      where kind = 'payout' and status = 'created' and created_at < now() - interval '1 hour' limit 50`;
    for (const w of wires)
      await applyWire(sql, mangopay, w.id).catch((err: unknown) =>
        app.log.warn({ err, wire: w.id }, "mangopay bank wire not read"),
      );
  }
  let sweeping: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (!sweeping)
      sweeping = sweep()
        .catch((err: unknown) => app.log.error({ err }, "mangopay sweep failed"))
        .finally(() => {
          sweeping = undefined;
        });
  }, 5 * 60_000);
  timer.unref();
  app.addHook("onClose", async () => clearInterval(timer));
  return sweep;
}
