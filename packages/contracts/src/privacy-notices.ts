import { z } from "zod";
import type { OrganisationLegalLink } from "./organisation";

/**
 * Who is responsible, shown in the notices (ADR 0312, GDPR Art. 13): where an organisation runs a
 * feature (its members, its courses and classes), its privacy notice comes first and is labelled,
 * then the platform's; for the platform's own features (a free learner's account, the private
 * companion) only the platform's.
 */
export interface PrivacyOrganisationRef {
  name: string;
  slug: string;
  /** Its privacy notice as stored under Legal texts (ADR 0250); null while it has none. */
  privacy: OrganisationLegalLink | null;
  /** Whether its pages are on the website (published, not hidden): an own text opens there, else in the portal (ADR 0350). */
  listed: boolean;
  /**
   * Who it serves (ADR 0485): an internal one informs its own people itself, so a missing notice is
   * never pointed out; a link to its employee notice is shown when it stored one.
   */
  audience: import("./organisation").OrganisationAudience;
}

export interface PrivacyNoticeView {
  /** The organisation the session belongs to; null in a platform session. */
  organisation: PrivacyOrganisationRef | null;
  /** The person learns there with their own platform account (a free learner), not as its member. */
  external: boolean;
}

/**
 * What an organisation receives about a free learner for one course, live session or class (ADR
 * 0310): derived from what the course really contains and what the organisation set up, in this order.
 */
export const sharedLearningData = [
  "identity",
  "bookings",
  "progress",
  "quizzes",
  "submissions",
  "labs",
  "modules",
  "policies",
  "live",
  "class",
  "mentoring",
  "certificate",
  "rating",
  "forwarding",
] as const;
export type SharedLearningData = (typeof sharedLearningData)[number];

export interface DataForOrganisationView {
  organisation: PrivacyOrganisationRef;
  /** What it is for: a course, a live session or a class. */
  for: "course" | "event" | "class";
  shared: SharedLearningData[];
}

/** One of course, event (with its invite code when not listed) or class. */
export const DataForOrganisationQuery = z
  .object({
    course: z.uuid().optional(),
    event: z.uuid().optional(),
    invite: z.string().min(1).max(100).optional(),
    class: z.uuid().optional(),
  })
  .refine((q) => [q.course, q.event, q.class].filter(Boolean).length === 1, {
    message: "ask for one course, event or class",
  });

/** Things an organisation's administrators still have to do (ADR 0312); gone once done. */
/** content_notices_open: reports about the organisation's content wait for its decision (ADR 0332). */
/**
 * audience_unconfirmed: who the organisation serves was derived from its data, to be checked once;
 * legal_texts_missing: an external organisation's page or prices are online without the texts they need (ADR 0485).
 */
export const organisationTodoKinds = [
  "privacy_notice_missing",
  "content_notices_open",
  "audience_unconfirmed",
  "legal_texts_missing",
] as const;
export type OrganisationTodoKind = (typeof organisationTodoKinds)[number];

export interface OrganisationTodo {
  kind: OrganisationTodoKind;
}

export interface OrganisationTodosView {
  todos: OrganisationTodo[];
}
