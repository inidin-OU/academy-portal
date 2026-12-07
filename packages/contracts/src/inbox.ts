import { z } from "zod";
import type { Role } from "./api";

/**
 * Inbox: messages within an organisation. Learners write to its trainers and admins and to other
 * learners they share a course or class with; staff write to everyone.
 * `question`: asked from a lesson, with where in the course. `live`: answers to the questions of a
 * live session, sent to everyone who took part.
 */
export const ConversationKind = z.enum(["direct", "question", "live"]);
export type ConversationKind = z.infer<typeof ConversationKind>;

/** Where a conversation started. Slides count from 0; positions are in milliseconds. */
export interface ConversationContext {
  courseId?: string;
  courseTitle?: string;
  learningObjectId?: string;
  learningObjectTitle?: string;
  slide?: number;
  positionMs?: number;
  sessionId?: string;
  sessionTitle?: string;
}

export interface InboxPerson {
  id: string;
  name: string;
  roles: Role[];
}

/**
 * The people someone can write to, grouped by where they know them from (Messages → Contacts).
 * The organisation's own people also find every colleague by searching; learners from its public
 * catalog (ADR 0023) see the trainers of what they learn and their course mates only.
 */
export interface InboxContacts {
  classes: { id: string; name: string; teachers: InboxPerson[]; learners: InboxPerson[] }[];
  /** Active courses with their author and the teachers of one's classes in them. */
  courses: { id: string; title: string; trainers: InboxPerson[] }[];
  /** Live sessions one is registered for that haven't ended, with their host. */
  liveSessions: { id: string; title: string; hosts: InboxPerson[] }[];
  /** One's manager, those reporting to one, and colleagues with the same manager; null for learners from the catalog. */
  team: { manager: InboxPerson | null; reports: InboxPerson[]; peers: InboxPerson[] } | null;
  admins: InboxPerson[];
  /** Whether searching finds every colleague in the organisation (its own people) or only the contacts above. */
  searchesColleagues: boolean;
}

export interface InboxMessage {
  id: string;
  /** Null once the author's account is gone. */
  author: InboxPerson | null;
  body: string;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  kind: ConversationKind;
  subject: string;
  context: ConversationContext;
  /** Everyone in it but the caller. In live conversations, learners see the staff only. */
  members: InboxPerson[];
  lastMessage: { author: string | null; preview: string; createdAt: string } | null;
  lastMessageAt: string;
  unread: number;
  /** Learners can't reply to a live session's answers (that would write to every participant). */
  canReply: boolean;
}

export interface ConversationDetail extends ConversationSummary {
  messages: InboxMessage[];
  /** Members the caller blocked: their messages are left out. */
  blocked: string[];
  /**
   * When the other members last opened it (ADR 0424), for "Read" under one's own messages: the
   * members the caller sees (`members`), without those who blocked the caller; in a live session's
   * conversation only for its staff. Members who never opened it are missing.
   */
  readBy: { userId: string; at: string }[];
}

export interface InboxList {
  conversations: ConversationSummary[];
  unread: number;
}

export const StartConversationRequest = z.object({
  recipientIds: z.array(z.uuid()).min(1).max(50),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10_000),
});
export type StartConversationRequest = z.infer<typeof StartConversationRequest>;

export const PostMessageRequest = z.object({ body: z.string().trim().min(1).max(10_000) });
export type PostMessageRequest = z.infer<typeof PostMessageRequest>;

/** A question about a lesson, sent to the course's trainers with the slide or video position. */
export const AskLessonQuestionRequest = z.object({
  text: z.string().trim().min(1).max(10_000),
  slide: z.number().int().min(0).max(10_000).optional(),
  positionMs: z.number().int().min(0).optional(),
});
export type AskLessonQuestionRequest = z.infer<typeof AskLessonQuestionRequest>;

// ── Blocking and reporting (ADR 0027) ─────────────────────────────────────

/** Someone the caller blocked in their organisation. */
export interface BlockedPerson {
  id: string;
  name: string;
}

export const BlockRequest = z.object({ userId: z.uuid() });
export type BlockRequest = z.infer<typeof BlockRequest>;

/** Reports a message: it goes to the organisation's administrators, or to the platform. */
export const ReportMessageRequest = z.object({ reason: z.string().trim().max(2000).default("") });
export type ReportMessageRequest = z.input<typeof ReportMessageRequest>;

// ── Messages from the platform's team (ADR 0027) ──────────────────────────

/** A conversation between the platform's team and one person, as either side sees it. */
export interface PlatformConversationSummary {
  id: string;
  subject: string;
  /** The person the team writes with. */
  person: { accountId: string; name: string; email: string; organisation: string | null };
  lastMessage: { fromTeam: boolean; author: string | null; preview: string; createdAt: string } | null;
  lastMessageAt: string;
  unread: number;
}

export interface PlatformMessage {
  id: string;
  fromTeam: boolean;
  /** The team member's or the person's name; null once the account is gone. */
  author: string | null;
  body: string;
  createdAt: string;
}

export interface PlatformConversationDetail extends PlatformConversationSummary {
  messages: PlatformMessage[];
  /** Whether the caller may answer (auditors of the team only read). */
  canReply: boolean;
  /** When the other side last read it (the person, for the team; the team, for the person); null before. */
  otherReadAt: string | null;
}

export const StartPlatformConversationRequest = z.object({
  recipientAccountId: z.uuid(),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10_000),
});
export type StartPlatformConversationRequest = z.infer<typeof StartPlatformConversationRequest>;
