import { z } from "zod";
import { Locale } from "./api";

/**
 * The public events an organisation can subscribe to (ADR 0033). Version 1 of the catalogue:
 * types are only ever added; a changed meaning gets a new type.
 */
export const webhookEventTypes = [
  "person.created",
  "person.updated",
  "person.deactivated",
  "person.reactivated",
  "person.erased",
  "enrollment.created",
  "enrollment.revoked",
  "course.published",
  "course.completed",
  "course.completion_revoked",
  "training.assigned",
  "training.due_soon",
  "training.overdue",
  "training.completed",
  "training.expiring",
  "training.dropped",
  "training.completion_revoked",
  "certificate.issued",
  "certificate.expiring",
  "certificate.revoked",
  "requirement.created",
  "team.training_overview",
  "live_session.scheduled",
  "live_session.changed",
  "live_session.cancelled",
  "course_run.started",
  "course_run.awaiting_approval",
  "course_run.completed",
  "course_run.failed",
  "course_run.cancelled",
  "invitation.accepted",
  "class.member_added",
  "program.assigned",
  // The person restricted the processing of their data, or lifted it (Art. 18, 19 GDPR, ADR 0293).
  "person.restricted",
  "person.restriction_lifted",
] as const;
export const WebhookEventType = z.enum(webhookEventTypes);
export type WebhookEventType = z.infer<typeof WebhookEventType>;

/** Groups for the settings page, in this order. */
export const webhookEventGroups: {
  id: "people" | "courses" | "trainings" | "live" | "courseRuns";
  events: WebhookEventType[];
}[] = [
  {
    id: "people",
    events: [
      "person.created",
      "invitation.accepted",
      "person.updated",
      "person.deactivated",
      "person.reactivated",
      "person.erased",
      "person.restricted",
      "person.restriction_lifted",
    ],
  },
  {
    id: "courses",
    events: [
      "enrollment.created",
      "program.assigned",
      "class.member_added",
      "enrollment.revoked",
      "course.published",
      "course.completed",
      "course.completion_revoked",
    ],
  },
  {
    id: "trainings",
    events: [
      "requirement.created",
      "team.training_overview",
      "training.assigned",
      "training.due_soon",
      "training.overdue",
      "training.completed",
      "training.expiring",
      "training.dropped",
      "training.completion_revoked",
      "certificate.issued",
      "certificate.expiring",
      "certificate.revoked",
    ],
  },
  { id: "live", events: ["live_session.scheduled", "live_session.changed", "live_session.cancelled"] },
  {
    id: "courseRuns",
    events: [
      "course_run.started",
      "course_run.awaiting_approval",
      "course_run.completed",
      "course_run.failed",
      "course_run.cancelled",
    ],
  },
];

/**
 * Where a subscription sends to: JSON for automations and own systems (ADR 0033), or a card in a
 * Microsoft Teams channel (workflow webhook) or a Slack channel (incoming webhook, ADR 0034).
 */
export const WebhookFormat = z.enum(["json", "teams", "slack"]);
export type WebhookFormat = z.infer<typeof WebhookFormat>;

/** What a Teams or Slack channel can get: news about teams, courses and sessions, never about one person. */
export const channelEventTypes = [
  "requirement.created",
  "team.training_overview",
  "course.published",
  "live_session.scheduled",
  "live_session.changed",
  "live_session.cancelled",
] as const satisfies readonly WebhookEventType[];
export const isChannelEvent = (e: WebhookEventType) => (channelEventTypes as readonly string[]).includes(e);

const Events = z
  .array(WebhookEventType)
  .min(1)
  .max(webhookEventTypes.length)
  .transform((v) => [...new Set(v)]);

export const CreateWebhookRequest = z
  .object({
    url: z.string().trim().min(1).max(2000),
    description: z.string().trim().max(200).default(""),
    events: Events,
    format: WebhookFormat.default("json"),
    /** Language of Teams and Slack messages. */
    locale: Locale.default("en"),
    /** Teams and Slack: only this team's news (and what concerns no team). */
    teamId: z.uuid().nullable().default(null),
  })
  .strict();
export type CreateWebhookRequest = z.input<typeof CreateWebhookRequest>;

/** A REST hook: an automation subscribes its own address, as Zapier and n8n do, and unsubscribes it by id. */
export const IntegrationSubscriptionRequest = z
  .object({
    url: z.string().trim().min(1).max(2000),
    events: Events,
    description: z.string().trim().max(200).default("Automation"),
  })
  .strict();
export type IntegrationSubscriptionRequest = z.input<typeof IntegrationSubscriptionRequest>;

export const UpdateWebhookRequest = z
  .object({
    url: z.string().trim().min(1).max(2000).optional(),
    description: z.string().trim().max(200).optional(),
    events: Events.optional(),
    /** Switching a subscription back on also clears a pause the platform made. */
    active: z.boolean().optional(),
    locale: Locale.optional(),
    teamId: z.uuid().nullable().optional(),
  })
  .strict();
export type UpdateWebhookRequest = z.input<typeof UpdateWebhookRequest>;

export interface WebhookView {
  id: string;
  url: string;
  description: string;
  events: WebhookEventType[];
  format: WebhookFormat;
  locale: Locale;
  team: { id: string; name: string } | null;
  /** The start of the signing secret; the whole secret is shown once, when it is made. */
  secretHint: string;
  active: boolean;
  /** Set when the platform paused it because deliveries kept failing. */
  pausedReason: "failing" | null;
  createdAt: string;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  /** Deliveries still waiting (first try or a retry). */
  pending: number;
}

export interface WebhookCreated {
  webhook: WebhookView;
  /** `whsec_…`: shown only now. */
  secret: string;
}

export interface WebhookDeliveryView {
  id: string;
  eventId: string;
  eventType: WebhookEventType | "webhook.test";
  status: "pending" | "delivered" | "failed";
  attempts: number;
  /** The receiver's HTTP status of the last try; null when it could not be reached. */
  lastStatus: number | null;
  lastError: string | null;
  createdAt: string;
  deliveredAt: string | null;
  nextAttemptAt: string | null;
}
