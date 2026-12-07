import { z } from "zod";

/**
 * Real-time gateway wire protocol (HLD §12). Topics are tenant-scoped:
 *   tenant:{tenantId}/activity            tenant-wide activity feed
 *   tenant:{tenantId}/course:{courseId}    per-course channel
 *   tenant:{tenantId}/user:{userId}        private inbox
 *   tenant:{tenantId}/hub:{hubId}          team hub channel (members only)
 * and, beyond organisations, for messages with the platform's team (ADR 0027):
 *   account:{accountId}                     a person's own account (sessions with or without an organisation)
 *   platform:messages                       the platform's team, for every conversation it has
 */
export const ClientMessage = z.discriminatedUnion("op", [
  /** `token`: the web app's session handle, or the learning app's device token with `dpop`, a proof of its key for GET <api>/v1/realtime (ADR 0383). */
  z.object({ op: z.literal("auth"), token: z.string(), dpop: z.string().max(4096).optional() }),
  z.object({ op: z.literal("subscribe"), topic: z.string().max(256), presence: z.boolean().optional() }),
  z.object({ op: z.literal("unsubscribe"), topic: z.string().max(256) }),
  z.object({ op: z.literal("publish"), topic: z.string().max(256), data: z.unknown() }),
  z.object({ op: z.literal("ping") }),
  // Point-to-point WebRTC signaling between two participants of the same live session.
  z.object({ op: z.literal("signal"), sessionId: z.uuid(), to: z.uuid(), data: z.unknown() }),
  // "Is typing" in a conversation, relayed to its other participants (ADR 0027, 0424): with the
  // platform's team (`platform`, the default, so older clients keep working) or in the organisation's
  // inbox (`inbox`).
  z.object({ op: z.literal("typing"), conversationId: z.uuid(), scope: z.enum(["platform", "inbox"]).optional() }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

export interface PresenceMember {
  userId: string;
  name: string;
}

export type ServerMessage =
  | { op: "ready"; userId: string }
  | { op: "subscribed"; topic: string; presence?: PresenceMember[] }
  | { op: "unsubscribed"; topic: string }
  | { op: "message"; topic: string; data: unknown }
  | { op: "presence"; topic: string; event: "join" | "leave"; member: PresenceMember }
  | { op: "pong" }
  | { op: "error"; code: string; message: string };

export const topics = {
  activity: (tenantId: string) => `tenant:${tenantId}/activity`,
  course: (tenantId: string, courseId: string) => `tenant:${tenantId}/course:${courseId}`,
  user: (tenantId: string, userId: string) => `tenant:${tenantId}/user:${userId}`,
  session: (tenantId: string, sessionId: string) => `tenant:${tenantId}/session:${sessionId}`,
  hub: (tenantId: string, hubId: string) => `tenant:${tenantId}/hub:${hubId}`,
  account: (accountId: string) => `account:${accountId}`,
  platformMessages: () => "platform:messages",
};

const ACCOUNT_TOPIC_RE = /^account:([0-9a-f-]{36})$/;

/** The topics outside organisations (see `topics.account` and `topics.platformMessages`), or null. */
export function parsePlatformTopic(topic: string): { kind: "account"; id: string } | { kind: "platform" } | null {
  if (topic === "platform:messages") return { kind: "platform" };
  const m = ACCOUNT_TOPIC_RE.exec(topic);
  return m ? { kind: "account", id: m[1]! } : null;
}

/**
 * What the server says about conversations with the platform's team, on the person's account
 * topic and the team's topic. No text travels here: the page loads the conversation for that.
 */
export type PlatformMessageEvent =
  | { kind: "platform_message"; conversationId: string; fromTeam: boolean }
  | { kind: "platform_typing"; conversationId: string; fromTeam: boolean; name: string }
  | { kind: "platform_read"; conversationId: string; side: "team" | "person"; at: string };

/**
 * What the server says about inbox conversations in an organisation, on each participant's own
 * user topic (ADR 0424). Only participants hear of them; no text travels here.
 *   inbox          a new message (the page loads the conversation)
 *   inbox_typing   another participant is typing (at most every two seconds)
 *   inbox_read     another participant opened it, at `at`
 */
export type InboxEvent =
  | { kind: "inbox"; conversationId: string }
  | { kind: "inbox_typing"; conversationId: string; userId: string; name: string }
  | { kind: "inbox_read"; conversationId: string; userId: string; at: string };

const TOPIC_RE = /^tenant:([0-9a-f-]{36})\/(activity|(?:course|user|session|hub):[0-9a-f-]{36})$/;

export function parseTopic(
  topic: string,
): { tenantId: string; kind: "activity" | "course" | "user" | "session" | "hub"; id?: string } | null {
  const m = TOPIC_RE.exec(topic);
  if (!m) return null;
  const tenantId = m[1]!;
  const rest = m[2]!;
  if (rest === "activity") return { tenantId, kind: "activity" };
  const [kind, id] = rest.split(":") as ["course" | "user" | "session" | "hub", string];
  return { tenantId, kind, id };
}
