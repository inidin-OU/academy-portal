/**
 * What Adyen calls: its standard webhook for the platform's account and for an organisation's own account,
 * and the balance platform webhook. No sign-in on these: each checks Adyen's HMAC signature first.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { applyTransfer, refreshStatus, tenantOfAccountHolder } from "../../../payments/marketplace-adyen.js";
import { bodySignature, itemSignature, sameSignature } from "../../../payments/adyen.js";
import type { AdyenContext } from "./context.js";

/** Platform: Adyen's standard webhook (payments, refunds, chargebacks). */
export function registerAdyenWebhook(app: FastifyInstance, ctx: AdyenContext) {
  const { config, handleItem } = ctx;
  app.post("/v1/payments/adyen/webhook", async (req, reply) => {
    const adyen = config.adyen;
    if (!adyen?.hmacKey) throw notFound("route");
    const body = z
      .object({
        notificationItems: z.array(z.object({ NotificationRequestItem: z.record(z.string(), z.any()) })).max(100),
      })
      .parse(req.body);
    const items = body.notificationItems.map((n) => n.NotificationRequestItem);
    // Every item carries its own signature; one that doesn't match refuses the whole call.
    if (items.some((i) => !sameSignature(i.additionalData?.hmacSignature, itemSignature(i, adyen.hmacKey!))))
      throw new HttpError(401, "signature", "the webhook signature doesn't match");
    try {
      for (const i of items)
        req.log.info({ event: i.eventCode, psp: i.pspReference, outcome: await handleItem(i) }, "adyen webhook");
    } catch (err) {
      req.log.error({ err }, "adyen webhook not handled");
      throw new HttpError(500, "webhook", "the webhook could not be booked");
    }
    return reply.type("text/plain").send("[accepted]");
  });
}

/** Platform: Adyen's balance platform webhook (account holders, transfers), signed over the raw body. */
export function registerAdyenPlatformWebhook(app: FastifyInstance, ctx: AdyenContext) {
  const { sql, config } = ctx;
  app.register(async (hook) => {
    hook.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: 1_048_576 }, (_req, body, done) =>
      done(null, body),
    );
    hook.post("/v1/payments/adyen/platform-webhook", async (req, reply) => {
      const adyen = config.adyen;
      if (!adyen?.platformHmacKey) throw notFound("route");
      const raw = String(req.body ?? "");
      if (!sameSignature(req.headers.hmacsignature, bodySignature(raw, adyen.platformHmacKey)))
        throw new HttpError(401, "signature", "the webhook signature doesn't match");
      let event: { type?: string; data?: Record<string, any> };
      try {
        event = JSON.parse(raw);
      } catch {
        throw new HttpError(400, "invalid_body", "not JSON");
      }
      const data = event.data ?? {};
      let outcome = "ignored";
      if (
        event.type === "balancePlatform.accountHolder.updated" ||
        event.type === "balancePlatform.accountHolder.created"
      ) {
        const tenantId = await tenantOfAccountHolder(sql, String(data.accountHolder?.id ?? ""));
        outcome = tenantId
          ? (await refreshStatus(sql, adyen, tenantId))
            ? "account refreshed"
            : "no account"
          : "unknown account";
      } else if (
        event.type === "balancePlatform.transfer.updated" ||
        event.type === "balancePlatform.transfer.created"
      ) {
        outcome = await applyTransfer(sql, {
          id: String(data.id ?? ""),
          status: String(data.status ?? ""),
          reason: data.reason ?? null,
        });
      }
      req.log.info({ type: event.type, outcome }, "adyen platform webhook");
      return reply.code(202).send({ received: true, outcome });
    });
  });
}

/** The standard webhook of the organisation's own account: every item signed with its HMAC key, else refused. */
export function registerOwnAdyenWebhook(app: FastifyInstance, ctx: AdyenContext) {
  const { sql, ownOf, handleItem } = ctx;
  app.post("/v1/payments/adyen/own/:tenantId/webhook", async (req, reply) => {
    const { tenantId } = z.object({ tenantId: z.uuid() }).parse(req.params);
    const a = await ownOf(tenantId);
    if (!a) throw notFound("route");
    const body = z
      .object({
        notificationItems: z.array(z.object({ NotificationRequestItem: z.record(z.string(), z.any()) })).max(100),
      })
      .parse(req.body);
    const items = body.notificationItems.map((n) => n.NotificationRequestItem);
    if (items.some((i) => !sameSignature(i.additionalData?.hmacSignature, itemSignature(i, a.hmacKey))))
      throw new HttpError(401, "signature", "the webhook signature doesn't match");
    // A signed call (Adyen's test notification too): the webhook works.
    await withTenant(
      sql,
      { tenantId },
      (tx) => tx`update organisation_adyen set webhook_checked_at = now() where tenant_id = ${tenantId}`,
    );
    try {
      for (const i of items) {
        req.log.info(
          {
            event: i.eventCode,
            psp: i.pspReference,
            tenantId,
            outcome: await handleItem(i, { tenantId, merchantAccount: a.account.merchantAccount }),
          },
          "adyen webhook of an organisation's own account",
        );
      }
    } catch (err) {
      req.log.error({ err }, "adyen webhook of an organisation's own account not handled");
      throw new HttpError(500, "webhook", "the webhook could not be booked");
    }
    return reply.type("text/plain").send("[accepted]");
  });
}
