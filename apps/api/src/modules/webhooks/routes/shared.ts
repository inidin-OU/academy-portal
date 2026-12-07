/**
 * What the webhook route parts share without any registration state: the parameter and OpenAPI schemas, the rows
 * and their public views, the subscription query, and the checks on a channel and on an address as shown.
 */
import { z } from "zod";
import {
  isChannelEvent,
  type Locale,
  type WebhookDeliveryView,
  type WebhookEventType,
  type WebhookFormat,
  type WebhookView,
} from "@academy/contracts";
import { type Tx } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";

/** A webhook by its id. */
export const IdParams = z.object({ id: z.uuid() });
/** A webhook and one of its deliveries. */
export const DeliveryParams = z.object({ id: z.uuid(), deliveryId: z.uuid() });
/** The delivery history, optionally of one status. */
export const DeliveriesQuery = z.object({ status: z.enum(["pending", "delivered", "failed"]).optional() });
/** Enough for one receiver per tool, without letting one organisation fan out without end. */
export const MAX_WEBHOOKS = 20;
/** A webhook subscription as the OpenAPI document shows it. */
export const WebhookSchema = z.object({
  id: z.uuid(),
  url: z.string(),
  description: z.string(),
  events: z.array(z.string()),
  format: z.enum(["json", "teams", "slack"]),
  locale: z.enum(["de", "en", "fr", "es", "it"]),
  team: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  secretHint: z.string(),
  active: z.boolean(),
  pausedReason: z.literal("failing").nullable(),
  createdAt: z.iso.datetime(),
  lastSuccessAt: z.iso.datetime().nullable(),
  lastFailureAt: z.iso.datetime().nullable(),
  pending: z.number(),
});
/** A webhook delivery as the OpenAPI document shows it. */
export const DeliverySchema = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  eventType: z.string(),
  status: z.enum(["pending", "delivered", "failed"]),
  attempts: z.number(),
  lastStatus: z.number().nullable(),
  lastError: z.string().nullable(),
  createdAt: z.iso.datetime(),
  deliveredAt: z.iso.datetime().nullable(),
  nextAttemptAt: z.iso.datetime().nullable(),
});
/** The ways in for a route: a machine token with the scope, a session, or a personal token. */
export const security = (scope: string) => [{ machine: [scope] }, { session: [] }, { personalToken: [] }];

/** A subscription row with its team's name and the number of deliveries still pending. */
export interface Row {
  id: string;
  url: string;
  description: string;
  events: WebhookEventType[];
  format: WebhookFormat;
  locale: Locale;
  teamId: string | null;
  teamName: string | null;
  secretHint: string;
  active: boolean;
  pausedReason: "failing" | null;
  createdAt: Date;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  pending: number;
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

/** The public view of a subscription row. */
export const toView = (r: Row): WebhookView => ({
  id: r.id,
  url: r.url,
  description: r.description,
  events: r.events,
  format: r.format,
  locale: r.locale,
  team: r.teamId ? { id: r.teamId, name: r.teamName ?? "" } : null,
  secretHint: r.secretHint,
  active: r.active,
  pausedReason: r.pausedReason,
  createdAt: r.createdAt.toISOString(),
  lastSuccessAt: iso(r.lastSuccessAt),
  lastFailureAt: iso(r.lastFailureAt),
  pending: r.pending,
});

/** A row of `webhook_deliveries` as the routes read it. */
export interface DeliveryRow {
  id: string;
  eventId: string;
  eventType: WebhookDeliveryView["eventType"];
  status: WebhookDeliveryView["status"];
  attempts: number;
  lastStatus: number | null;
  lastError: string | null;
  createdAt: Date;
  deliveredAt: Date | null;
  nextAttemptAt: Date;
}

/** The public view of a delivery row; the next attempt only while it is pending. */
export const toDelivery = (r: DeliveryRow): WebhookDeliveryView => ({
  id: r.id,
  eventId: r.eventId,
  eventType: r.eventType,
  status: r.status,
  attempts: r.attempts,
  lastStatus: r.lastStatus,
  lastError: r.lastError,
  createdAt: r.createdAt.toISOString(),
  deliveredAt: iso(r.deliveredAt),
  nextAttemptAt: r.status === "pending" ? r.nextAttemptAt.toISOString() : null,
});

/** The subscriptions with their team and pending count; callers add the filter and the order. */
export const select = (tx: Tx) => tx`
  select s.id, s.url, s.description, s.events, s.format, s.locale, s.team_id, t.name as team_name, s.secret_hint, s.active, s.paused_reason, s.created_at, s.last_success_at, s.last_failure_at,
    (select count(*)::int from webhook_deliveries d where d.subscription_id = s.id and d.status = 'pending') as pending
  from webhook_subscriptions s left join teams t on t.id = s.team_id
`;

/** One subscription's public view, or 404. */
export async function one(tx: Tx, id: string): Promise<WebhookView> {
  const [row] = await tx<Row[]>`${select(tx)} where s.id = ${id}`;
  if (!row) throw notFound("webhook");
  return toView(row);
}

/** Channels (Teams, Slack) get news about teams, courses and sessions only; a team must be the organisation's. */
export async function checkChannel(tx: Tx, format: WebhookFormat, events: WebhookEventType[], teamId: string | null) {
  if (format !== "json" && !events.every(isChannelEvent))
    throw new HttpError(400, "webhook_channel_events", "a channel only gets events about teams, courses and sessions");
  if (format === "json" && teamId)
    throw new HttpError(400, "validation_failed", "teamId: only for Teams and Slack channels");
  if (teamId) {
    const [team] = await tx`select id from teams where id = ${teamId}`;
    if (!team) throw notFound("team");
  }
}

/** The address as shown: no query string, which may carry a receiver's key (Teams workflows do). */
export const shown = (url: string) => {
  const u = new URL(url);
  return `${u.origin}${u.pathname}`;
};
