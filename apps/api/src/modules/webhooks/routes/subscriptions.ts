/**
 * The webhook routes for subscriptions: listing, creating, changing and deleting them on the webhooks page, and the
 * REST hooks through which Zapier, n8n and Make subscribe and unsubscribe themselves.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CreateWebhookRequest,
  IntegrationSubscriptionRequest,
  UpdateWebhookRequest,
  type WebhookEventType,
  type WebhookFormat,
} from "@academy/contracts";
import { withIntegrationTenant, actorAudit } from "../../integration-api/auth.js";
import { documented } from "../../integration-api/openapi.js";
import { audit } from "../../../compliance/audit.js";
import { notFound, parseBody } from "../../../errors.js";
import { checkWebhookUrl } from "../../../webhooks/delivery.js";
import type { WebhookRouteContext } from "./context.js";
import { checkChannel, IdParams, one, security, select, shown, toView, WebhookSchema, type Row } from "./shared.js";

/** Registers listing the organisation's webhooks and creating one, its signing secret shown once. */
export function registerWebhookList(app: FastifyInstance, ctx: WebhookRouteContext) {
  const { sql, admins, create } = ctx;
  app.get(
    "/v1/admin/webhooks",
    {
      ...admins,
      ...documented("List webhook subscriptions", {
        response: z.object({ webhooks: z.array(WebhookSchema) }),
        security: security("webhooks:read"),
      }),
    },
    async (req) => {
      const rows = await withIntegrationTenant(
        sql,
        req.integrationActor!,
        (tx) => tx<Row[]>`${select(tx)} order by s.created_at`,
      );
      return { webhooks: rows.map(toView) };
    },
  );

  app.post(
    "/v1/admin/webhooks",
    {
      ...admins,
      ...documented("Create webhook; signing secret shown once", {
        body: CreateWebhookRequest,
        response: z.object({ webhook: WebhookSchema, secret: z.string() }),
        status: 201,
        security: security("webhooks:write"),
      }),
    },
    async (req, reply) => {
      return reply.code(201).send(await create(req.integrationActor!, req.body));
    },
  );
}

/** Registers changing a webhook (address, events, team, on or off) and deleting it with its history. */
export function registerWebhookChanges(app: FastifyInstance, ctx: WebhookRouteContext) {
  const { sql, config, admins, remove } = ctx;
  app.patch(
    "/v1/admin/webhooks/:id",
    {
      ...admins,
      ...documented("Update webhook", {
        body: UpdateWebhookRequest,
        response: z.object({ webhook: WebhookSchema }),
        security: security("webhooks:write"),
      }),
    },
    async (req) => {
      const { id } = IdParams.parse(req.params);
      const body = parseBody(UpdateWebhookRequest, req.body);
      const url = body.url === undefined ? undefined : await checkWebhookUrl(body.url, config);
      const webhook = await withIntegrationTenant(sql, req.integrationActor!, async (tx) => {
        const [row] = await tx<
          { id: string; active: boolean; format: WebhookFormat; events: WebhookEventType[]; teamId: string | null }[]
        >`
        select id, active, format, events, team_id from webhook_subscriptions where id = ${id} for update
      `;
        if (!row) throw notFound("webhook");
        await checkChannel(
          tx,
          row.format,
          body.events ?? row.events,
          body.teamId === undefined ? row.teamId : body.teamId,
        );
        await tx`
        update webhook_subscriptions set
          url = coalesce(${url ?? null}, url),
          description = coalesce(${body.description ?? null}, description),
          events = coalesce(${body.events ?? null}::text[], events),
          active = coalesce(${body.active ?? null}, active),
          locale = coalesce(${body.locale ?? null}, locale),
          team_id = case when ${body.teamId !== undefined} then ${body.teamId ?? null}::uuid else team_id end,
          paused_reason = case when ${body.active ?? null}::boolean is not null then null else paused_reason end,
          updated_at = now()
        where id = ${id}
      `;
        // Switched on again: what waited is sent now, not at the next planned retry.
        if (body.active && !row.active)
          await tx`update webhook_deliveries set next_attempt_at = now() where subscription_id = ${id} and status = 'pending'`;
        await audit(tx, {
          ...actorAudit(req.integrationActor!),
          action: "webhook.updated",
          target: id,
          details: {
            ...actorAudit(req.integrationActor!).details,
            ...(url ? { url: shown(url) } : {}),
            ...(body.events ? { events: body.events } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
          },
        });
        return one(tx, id);
      });
      return { webhook };
    },
  );

  app.delete(
    "/v1/admin/webhooks/:id",
    {
      ...admins,
      ...documented("Delete webhook and history", {
        response: z.object({ ok: z.literal(true) }),
        security: security("webhooks:write"),
      }),
    },
    async (req) => {
      const { id } = IdParams.parse(req.params);
      await remove(req.integrationActor!, id);
      return { ok: true };
    },
  );
}

/** Registers the REST hooks: Zapier, n8n and Make list, subscribe and unsubscribe JSON subscriptions themselves. */
export function registerRestHooks(app: FastifyInstance, ctx: WebhookRouteContext) {
  const { sql, admins, create, remove } = ctx;
  // ── REST hooks: Zapier, n8n and Make subscribe and unsubscribe themselves ──

  app.get(
    "/v1/integration-api/subscriptions",
    {
      ...admins,
      ...documented("List the organisation's event subscriptions", {
        response: z.object({ items: z.array(WebhookSchema) }),
        security: security("webhooks:read"),
      }),
    },
    async (req) => {
      const rows = await withIntegrationTenant(
        sql,
        req.integrationActor!,
        (tx) => tx<Row[]>`${select(tx)} where s.format = 'json' order by s.created_at`,
      );
      return { items: rows.map(toView) };
    },
  );

  app.post(
    "/v1/integration-api/subscriptions",
    {
      ...admins,
      ...documented("Subscribe an address to events (REST hook); signing secret shown once", {
        body: IntegrationSubscriptionRequest,
        response: z.object({ id: z.uuid(), webhook: WebhookSchema, secret: z.string() }),
        status: 201,
        security: security("webhooks:write"),
      }),
    },
    async (req, reply) => {
      const body = parseBody(IntegrationSubscriptionRequest, req.body);
      const made = await create(req.integrationActor!, { ...body, format: "json" });
      return reply.code(201).send({ id: made.webhook.id, ...made });
    },
  );

  app.delete(
    "/v1/integration-api/subscriptions/:id",
    {
      ...admins,
      ...documented("Unsubscribe a JSON REST hook and remove its history", {
        response: z.object({ ok: z.literal(true) }),
        security: security("webhooks:write"),
      }),
    },
    async (req) => {
      const { id } = IdParams.parse(req.params);
      await remove(req.integrationActor!, id, "json");
      return { ok: true };
    },
  );
}
