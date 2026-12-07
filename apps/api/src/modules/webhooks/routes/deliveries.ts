/**
 * The webhook routes around sending: rotating a webhook's signing secret, sending a test event, reading the
 * delivery history, and sending one delivery again.
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withIntegrationTenant, actorAudit } from "../../integration-api/auth.js";
import { documented } from "../../integration-api/openapi.js";
import { audit } from "../../../compliance/audit.js";
import { HttpError, notFound } from "../../../errors.js";
import { F_WEBHOOK_SECRET, newWebhookSecret } from "../../../webhooks/delivery.js";
import type { WebhookRouteContext } from "./context.js";
import {
  DeliveriesQuery,
  DeliveryParams,
  DeliverySchema,
  IdParams,
  one,
  security,
  toDelivery,
  WebhookSchema,
  type DeliveryRow,
} from "./shared.js";

/** Registers rotating a webhook's signing secret and sending it a test event now. */
export function registerWebhookSecretAndTest(app: FastifyInstance, ctx: WebhookRouteContext) {
  const { sql, keyring, dispatcher, admins } = ctx;
  /** A new signing secret; the old one stops working at once. */
  app.post(
    "/v1/admin/webhooks/:id/secret",
    {
      ...admins,
      ...documented("Rotate signing secret", {
        response: z.object({ webhook: WebhookSchema, secret: z.string() }),
        security: security("webhooks:write"),
      }),
    },
    async (req) => {
      const { id } = IdParams.parse(req.params);
      const user = { tid: req.integrationActor!.tenantId, sub: req.integrationActor!.userId ?? null };
      const secret = newWebhookSecret();
      const webhook = await withIntegrationTenant(sql, req.integrationActor!, async (tx) => {
        const sealed = await keyring.encrypt(tx, user.tid, F_WEBHOOK_SECRET, secret);
        const [row] =
          await tx`update webhook_subscriptions set secret = ${sealed}, secret_hint = ${secret.slice(0, 10)}, updated_at = now() where id = ${id} returning id`;
        if (!row) throw notFound("webhook");
        await audit(tx, { ...actorAudit(req.integrationActor!), action: "webhook.secret_rotated", target: id });
        return one(tx, id);
      });
      return { webhook, secret };
    },
  );

  /** Sends a `webhook.test` event now (also to a paused webhook) and answers with what the receiver said. */
  app.post(
    "/v1/admin/webhooks/:id/test",
    {
      ...admins,
      ...documented("Send webhook test", {
        response: z.object({ delivery: DeliverySchema }),
        security: security("webhooks:write"),
      }),
    },
    async (req) => {
      const { id } = IdParams.parse(req.params);
      const tenantId = req.integrationActor!.tenantId;
      const deliveryId = await withIntegrationTenant(sql, req.integrationActor!, async (tx) => {
        const [sub] = await tx`select id from webhook_subscriptions where id = ${id}`;
        if (!sub) throw notFound("webhook");
        const eventId = randomUUID();
        const payload = {
          specversion: "1.0",
          id: eventId,
          type: "webhook.test",
          source: "academy",
          subject: `webhooks/${id}`,
          time: new Date().toISOString(),
          datacontenttype: "application/json",
          organisationid: tenantId,
          data: { webhookId: id },
        };
        const [row] = await tx<{ id: string }[]>`
        insert into webhook_deliveries (tenant_id, subscription_id, event_id, event_type, dedupe_key, payload, next_attempt_at)
        values (${tenantId}, ${id}, ${eventId}, 'webhook.test', ${`test:${eventId}`}, ${tx.json(payload)}, 'infinity')
        returning id
      `;
        return row!.id;
      });
      await dispatcher.deliverNow(tenantId, deliveryId);
      // A test is not retried by itself: it was a one-off check.
      const [row] = await withIntegrationTenant(
        sql,
        req.integrationActor!,
        (tx) => tx<DeliveryRow[]>`
      update webhook_deliveries set status = case when status = 'pending' then 'failed' else status end
      where id = ${deliveryId} returning *
    `,
      );
      if (!row) throw notFound("delivery");
      return { delivery: toDelivery(row!) };
    },
  );
}

/** Registers reading a webhook's delivery history and sending one delivery again. */
export function registerWebhookDeliveries(app: FastifyInstance, ctx: WebhookRouteContext) {
  const { sql, dispatcher, admins } = ctx;
  app.get(
    "/v1/admin/webhooks/:id/deliveries",
    {
      ...admins,
      ...documented("Read webhook delivery history", {
        query: DeliveriesQuery,
        response: z.object({ deliveries: z.array(DeliverySchema) }),
        security: security("webhooks:read"),
      }),
    },
    async (req) => {
      const { id } = IdParams.parse(req.params);
      const { status } = DeliveriesQuery.parse(req.query);
      const rows = await withIntegrationTenant(sql, req.integrationActor!, async (tx) => {
        const [sub] = await tx`select id from webhook_subscriptions where id = ${id}`;
        if (!sub) throw notFound("webhook");
        return tx<DeliveryRow[]>`
        select id, event_id, event_type, status, attempts, last_status, last_error, created_at, delivered_at, next_attempt_at
        from webhook_deliveries where subscription_id = ${id} ${status ? tx`and status = ${status}` : tx``}
        order by created_at desc limit 100
      `;
      });
      return { deliveries: rows.map(toDelivery) };
    },
  );

  /** Sends one delivery again now, e.g. after the receiver was fixed. */
  app.post(
    "/v1/admin/webhooks/:id/deliveries/:deliveryId/retry",
    {
      ...admins,
      ...documented("Replay webhook delivery", {
        response: z.object({ delivery: DeliverySchema }),
        security: security("webhooks:write"),
      }),
    },
    async (req) => {
      const { id, deliveryId } = DeliveryParams.parse(req.params);
      const tenantId = req.integrationActor!.tenantId;
      const [found] = await withIntegrationTenant(
        sql,
        req.integrationActor!,
        (tx) => tx`select id from webhook_deliveries where id = ${deliveryId} and subscription_id = ${id}`,
      );
      if (!found) throw notFound("delivery");
      const outcome = await dispatcher.deliverNow(tenantId, deliveryId);
      if (!outcome) throw new HttpError(409, "webhook_delivery_busy", "this delivery is being sent right now");
      const [row] = await withIntegrationTenant(
        sql,
        req.integrationActor!,
        (tx) => tx<DeliveryRow[]>`select * from webhook_deliveries where id = ${deliveryId}`,
      );
      if (!row) throw notFound("delivery");
      return { delivery: toDelivery(row!) };
    },
  );
}
