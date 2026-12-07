/**
 * What Viva calls: its webhooks and the buyer's way back from its checkout, for the platform's accounts
 * and for an organisation's own account, and the six-hourly chargeback sweep. No sign-in on these.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { merchantWebhookKey, webhookKey } from "../../../payments/viva.js";
import { Event } from "./common.js";
import type { VivaContext } from "./context.js";

const TenantParam = z.object({ tenantId: z.uuid() });

/** Platform: Viva's webhooks. Viva checks an address with a GET asking for the account's key. */
export function registerVivaWebhooks(app: FastifyInstance, ctx: VivaContext) {
  const { config, handle } = ctx;
  for (const [path, from] of [
    ["/v1/payments/viva/webhook", "marketplace"],
    ["/v1/payments/viva/isv-webhook", "isv"],
  ] as const) {
    const configured = () => (from === "marketplace" ? !!config.viva?.marketplace : !!config.viva?.isv);
    app.get(path, async () => {
      if (!configured()) throw notFound("route");
      try {
        return { Key: await webhookKey(config.viva!, from) };
      } catch (err) {
        app.log.warn({ err }, "viva webhook key not read");
        throw new HttpError(502, "payment_provider", "Viva could not be reached");
      }
    });
    app.post(path, async (req) => {
      if (!configured()) throw notFound("route");
      const event = Event.parse(req.body);
      try {
        const outcome = await handle(event, from);
        req.log.info({ event: event.EventTypeId, from, outcome }, "viva webhook");
        return { received: true };
      } catch (err) {
        // Viva tries again every hour, 24 times.
        req.log.error({ err }, "viva webhook not handled");
        throw new HttpError(500, "webhook", "the webhook could not be booked");
      }
    });
  }
}

/** The buyer back from Viva's checkout (the payment source's addresses). */
export function registerVivaReturns(app: FastifyInstance, ctx: VivaContext) {
  const { config, byCode, payment } = ctx;
  app.get("/v1/payments/viva/return", async (req, reply) => {
    const q = z
      .object({
        t: z.string().optional(),
        s: z
          .string()
          .regex(/^\d{1,20}$/)
          .optional(),
      })
      .parse(req.query);
    const o = await byCode(q.s ?? null);
    // The redirect proves nothing: the transaction is read back, and the webhook books it as well.
    if (o && q.t && z.uuid().safeParse(q.t).success && config.viva) {
      await payment(q.t, o.merchantId).catch((err: unknown) =>
        req.log.warn({ err, order: o.id }, "viva payment not read back on return"),
      );
    }
    return reply.redirect(o?.returnUrl ?? config.webUrl, 303);
  });
  app.get("/v1/payments/viva/failed", async (req, reply) => {
    const q = z
      .object({
        s: z
          .string()
          .regex(/^\d{1,20}$/)
          .optional(),
      })
      .parse(req.query);
    const o = await byCode(q.s ?? null);
    return reply.redirect(o?.cancelUrl ?? config.webUrl, 303);
  });
}

/** Chargebacks show only in a transaction's state: the sweep reads them every six hours, one run at a time. */
export function scheduleVivaSweep(app: FastifyInstance, ctx: VivaContext) {
  const { sweep } = ctx;
  let sweeping: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (!sweeping)
      sweeping = sweep()
        .catch((err: unknown) => app.log.error({ err }, "viva sweep failed"))
        .finally(() => {
          sweeping = undefined;
        });
  }, 6 * 3600_000);
  timer.unref();
  app.addHook("onClose", async () => clearInterval(timer));
}

/** The webhook of the organisation's own account, at the address it entered in its Viva dashboard. */
export function registerOwnVivaWebhooks(app: FastifyInstance, ctx: VivaContext) {
  const { sql, ownOf, handleOwn } = ctx;
  /** Viva checks the address the organisation entered in its dashboard with a GET asking for its account's key; Academy notes that it did. */
  app.get("/v1/payments/viva/own/:tenantId/webhook", async (req) => {
    const { tenantId } = TenantParam.parse(req.params);
    const a = await ownOf(tenantId);
    if (!a) throw notFound("route");
    let key: string;
    try {
      key = await merchantWebhookKey(a.merchant);
    } catch (err) {
      req.log.warn({ err, tenantId }, "viva webhook key of the organisation's account not read");
      throw new HttpError(502, "payment_provider", "Viva could not be reached");
    }
    await withTenant(
      sql,
      { tenantId },
      (tx) =>
        tx`update organisation_viva set webhook_checked_at = now() where tenant_id = ${tenantId} and merchant_id = ${a.merchant.merchantId}`,
    );
    return { Key: key };
  });
  app.post("/v1/payments/viva/own/:tenantId/webhook", async (req) => {
    const { tenantId } = TenantParam.parse(req.params);
    const event = Event.parse(req.body);
    const a = await ownOf(tenantId);
    // No account stored (any more): nothing to read back with, and nothing for Viva to try again.
    if (!a) return { received: true };
    try {
      const outcome = await handleOwn(event, { tenantId, merchant: a.merchant });
      req.log.info({ event: event.EventTypeId, tenantId, outcome }, "viva webhook of an organisation's own account");
      return { received: true };
    } catch (err) {
      req.log.error({ err }, "viva webhook of an organisation's own account not handled");
      throw new HttpError(500, "webhook", "the webhook could not be booked");
    }
  });
}

/** The buyer back from Viva's checkout, by the addresses of Academy's payment source in the organisation's account. */
export function registerOwnVivaReturns(app: FastifyInstance, ctx: VivaContext) {
  const { config, ownOf, byCode, payment } = ctx;
  app.get("/v1/payments/viva/own/:tenantId/return", async (req, reply) => {
    const { tenantId } = TenantParam.parse(req.params);
    const q = z
      .object({
        t: z.string().optional(),
        s: z
          .string()
          .regex(/^\d{1,20}$/)
          .optional(),
      })
      .parse(req.query);
    const a = await ownOf(tenantId);
    const own = a ? { tenantId, merchant: a.merchant } : undefined;
    const o = own ? await byCode(q.s ?? null, own) : null;
    // The redirect proves nothing: the transaction is read back, and the webhook books it as well.
    if (o && own && q.t && z.uuid().safeParse(q.t).success) {
      await payment(q.t, own.merchant.merchantId, own).catch((err: unknown) =>
        req.log.warn({ err, order: o.id }, "viva payment not read back on return"),
      );
    }
    return reply.redirect(o?.returnUrl ?? config.webUrl, 303);
  });
  app.get("/v1/payments/viva/own/:tenantId/failed", async (req, reply) => {
    const { tenantId } = TenantParam.parse(req.params);
    const q = z
      .object({
        s: z
          .string()
          .regex(/^\d{1,20}$/)
          .optional(),
      })
      .parse(req.query);
    const a = await ownOf(tenantId);
    const o = a ? await byCode(q.s ?? null, { tenantId, merchant: a.merchant }) : null;
    return reply.redirect(o?.cancelUrl ?? config.webUrl, 303);
  });
}
