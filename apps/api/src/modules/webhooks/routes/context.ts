/**
 * What the webhook route parts share, built once per registration: the services, the route options that resolve
 * who acts and with which scope, and creating and removing a subscription, which the webhooks page and the REST
 * hooks both use.
 */
import { CreateWebhookRequest } from "@academy/contracts";
import {
  integrationActor,
  withIntegrationTenant,
  actorAudit,
  type AuthDeps,
  type IntegrationActor,
} from "../../integration-api/auth.js";
import { audit } from "../../../compliance/audit.js";
import type { Keyring } from "../../../crypto/keyring.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import {
  checkWebhookUrl,
  F_WEBHOOK_SECRET,
  newWebhookSecret,
  type WebhookDispatcher,
} from "../../../webhooks/delivery.js";
import { checkChannel, MAX_WEBHOOKS, one, shown } from "./shared.js";

/** The services the webhook routes use. */
export type WebhookRouteDeps = AuthDeps & { keyring: Keyring; dispatcher: WebhookDispatcher };

/**
 * Builds the context the webhook route parts share: the route options whose preHandler resolves the acting
 * integration actor (read scope for GET, write scope otherwise), and creating and removing a subscription.
 */
export function webhookContext({ sql, redis, keyring, config, dispatcher }: WebhookRouteDeps) {
  const admins = {
    preHandler: async (req: import("fastify").FastifyRequest, reply: import("fastify").FastifyReply) => {
      req.integrationActor = await integrationActor(
        req,
        reply,
        { sql, redis, config },
        req.method === "GET" ? "webhooks:read" : "webhooks:write",
      );
    },
  };

  /** Creates a subscription, from the webhooks page or an automation's REST hook. */
  const create = async (actor: IntegrationActor, input: unknown) => {
    const body = parseBody(CreateWebhookRequest, input);
    const url = await checkWebhookUrl(body.url, config);
    const user = { tid: actor.tenantId, sub: actor.userId ?? null };
    const secret = newWebhookSecret();
    const webhook = await withIntegrationTenant(sql, actor, async (tx) => {
      // One writer at a time per organisation, so the limit holds.
      await tx`select id from tenants where id = ${user.tid} for update`;
      const [{ n }] = (await tx`select count(*)::int as n from webhook_subscriptions`) as unknown as [{ n: number }];
      if (n >= MAX_WEBHOOKS)
        throw new HttpError(409, "webhook_limit", `an organisation can have at most ${MAX_WEBHOOKS} webhooks`);
      await checkChannel(tx, body.format, body.events, body.teamId);
      const sealed = await keyring.encrypt(tx, user.tid, F_WEBHOOK_SECRET, secret);
      const [row] = await tx<{ id: string }[]>`
        insert into webhook_subscriptions (tenant_id, url, description, events, format, locale, team_id, secret, secret_hint, created_by)
        values (${user.tid}, ${url}, ${body.description}, ${body.events}, ${body.format}, ${body.locale}, ${body.teamId}, ${sealed}, ${secret.slice(0, 10)}, ${user.sub})
        returning id
      `;
      await audit(tx, {
        ...actorAudit(actor),
        action: "webhook.created",
        target: row!.id,
        details: { ...actorAudit(actor).details, url: shown(url), events: body.events, format: body.format },
      });
      return one(tx, row!.id);
    });
    return { webhook, secret };
  };

  const remove = (actor: IntegrationActor, id: string, format?: "json") =>
    withIntegrationTenant(sql, actor, async (tx) => {
      const [row] = await tx<
        { url: string }[]
      >`delete from webhook_subscriptions where id = ${id} ${format ? tx`and format = ${format}` : tx``} returning url`;
      if (!row) throw notFound("webhook");
      await audit(tx, {
        ...actorAudit(actor),
        action: "webhook.deleted",
        target: id,
        details: { ...actorAudit(actor).details, url: shown(row.url) },
      });
    });

  return { sql, keyring, config, dispatcher, admins, create, remove };
}

/** What every webhook route part gets: the services, the route options, and creating and removing. */
export type WebhookRouteContext = ReturnType<typeof webhookContext>;
