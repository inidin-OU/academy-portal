import { z } from "zod";

// ── Support tickets (ADR 0026) ──────────────────────────────────────────────

/**
 * "report": a reported message; "server": a limit the server status saw passed. Neither is picked by hand.
 * "complaint": about a decision of the platform, how it works or its keeping to the Terms (P2B Art. 11,
 * Terms for Organisations § 15); it always goes to the platform's team (ADR 0267).
 * "privacy": a notice that a person's data was rectified, erased or restricted (Art. 19 GDPR), filed
 * by the platform for the person's own change (ADR 0293); not picked by hand either.
 * "data_request": a request about data, or an instruction of the controller about its data (an
 * organisation's administrators, e.g. to erase it before its time to retrieve its data is over).
 * Only such a ticket, still open, carries an erasure on instruction, which a second person of the
 * platform's team confirms (ADR 0439).
 */
export const ticketCategories = [
  "question",
  "problem",
  "access",
  "billing",
  "content",
  "other",
  "report",
  "server",
  "complaint",
  "privacy",
  "data_request",
] as const;
export const TicketCategory = z.enum(ticketCategories);
export type TicketCategory = z.infer<typeof TicketCategory>;

export const ticketPriorities = ["low", "normal", "high", "urgent"] as const;
export const TicketPriority = z.enum(ticketPriorities);
export type TicketPriority = z.infer<typeof TicketPriority>;

/** New → open (someone is on it) → waiting (for the person's answer) → resolved → closed. */
export const ticketStatuses = ["new", "open", "waiting", "resolved", "closed"] as const;
export const TicketStatus = z.enum(ticketStatuses);
export type TicketStatus = z.infer<typeof TicketStatus>;

/**
 * How fast those who handle a ticket answer and solve it, by priority, in hours from its opening.
 * While the ticket waits for its reporter, nothing is overdue.
 */
export const TICKET_SLA_HOURS: Record<TicketPriority, { response: number; resolution: number }> = {
  urgent: { response: 1, resolution: 8 },
  high: { response: 4, resolution: 24 },
  normal: { response: 8, resolution: 72 },
  low: { response: 24, resolution: 168 },
};

/** Where a ticket stands against TICKET_SLA_HOURS: the deadlines still open, and which one passed. */
export interface TicketSla {
  respondBy: string | null;
  resolveBy: string | null;
  overdue: "response" | "resolution" | null;
}

/** Who handles a ticket: the organisation's administrators or the platform's team. */
export type TicketQueue = "organisation" | "platform";
/** Which side wrote a message. */
export type TicketSide = "reporter" | "organisation" | "platform";

export interface TicketPerson {
  name: string;
  email: string;
}

export interface TicketSummary {
  id: string;
  number: number;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  queue: TicketQueue;
  /** Handed on to the platform by the organisation's administrators. */
  escalated: boolean;
  organisation: { id: string; name: string } | null;
  reporter: TicketPerson;
  assignee: (TicketPerson & { accountId: string }) | null;
  sla: TicketSla;
  /** The reporter's stars (1–5) once it was solved. */
  rating: number | null;
  /** Merged into another ticket of the same person, which carries its messages now. */
  mergedInto: { id: string; number: number } | null;
  createdAt: string;
  updatedAt: string;
}

export interface TicketFile {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
}

export interface TicketMessage {
  id: string;
  side: TicketSide;
  author: TicketPerson | null;
  body: string;
  internal: boolean;
  files: TicketFile[];
  createdAt: string;
}

export interface TicketEvent {
  kind: "opened" | "status" | "priority" | "assigned" | "escalated" | "merged" | "rated";
  value: string | null;
  actor: TicketPerson | null;
  at: string;
}

/** What the person looking at a ticket may do with it. */
export interface TicketAccess {
  /** Opened it: replies, closes, reopens by replying. */
  reporter: boolean;
  /** Handles it (status, priority, assignment, internal notes), as the organisation's administrators or the platform's team. */
  handler: TicketQueue | null;
  /** Reads it without changing anything (the platform's auditors; the organisation after handing it on). */
  readOnly: boolean;
  /** May hand it on to the platform (the organisation's administrators, while it is theirs). */
  canEscalate: boolean;
  /** The reporter rates it once it is resolved or closed. */
  canRate: boolean;
}

export interface TicketDetail extends TicketSummary {
  context: { page?: string; userAgent?: string };
  ratingComment: string | null;
  messages: TicketMessage[];
  events: TicketEvent[];
  access: TicketAccess;
}

/** Someone who may be assigned the ticket. */
export interface TicketAssignee {
  accountId: string;
  name: string;
  email: string;
}

export const CreateTicketRequest = z.object({
  subject: z.string().trim().min(3).max(200),
  category: TicketCategory.exclude(["report", "server", "privacy"]),
  priority: TicketPriority.default("normal"),
  body: z.string().trim().min(1).max(20_000),
  context: z.object({ page: z.string().max(500).optional(), userAgent: z.string().max(500).optional() }).default({}),
});
export type CreateTicketRequest = z.input<typeof CreateTicketRequest>;

export const TicketReplyRequest = z.object({
  body: z.string().trim().min(1).max(20_000),
  /** Handlers only: a note the reporter doesn't see. */
  internal: z.boolean().default(false),
});
export type TicketReplyRequest = z.input<typeof TicketReplyRequest>;

/** Handlers change status, priority and who is on it (null: nobody); the reporter only closes. */
export const UpdateTicketRequest = z.object({
  status: TicketStatus.optional(),
  priority: TicketPriority.optional(),
  assigneeAccountId: z.uuid().nullable().optional(),
});
export type UpdateTicketRequest = z.infer<typeof UpdateTicketRequest>;

export const TicketListQuery = z.object({
  /** "mine": opened by me; "organisation" / "platform": the queue I handle. */
  scope: z.enum(["mine", "organisation", "platform"]).default("mine"),
  /** "active": not resolved or closed. */
  status: z.union([TicketStatus, z.literal("active"), z.literal("all")]).default("active"),
});
export type TicketListQuery = z.input<typeof TicketListQuery>;

/** The reporter's stars for a solved ticket, with an optional word. */
export const RateTicketRequest = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
});
export type RateTicketRequest = z.infer<typeof RateTicketRequest>;

/** Moves this ticket's messages into another ticket of the same person (by its number) and closes it. */
export const MergeTicketRequest = z.object({ into: z.number().int().positive() });
export type MergeTicketRequest = z.infer<typeof MergeTicketRequest>;

/** A prepared answer of the organisation's administrators or the platform's team. */
export interface TicketCannedReply {
  id: string;
  title: string;
  body: string;
}

export const CreateCannedReplyRequest = z.object({
  queue: z.enum(["organisation", "platform"]),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(20_000),
});
export type CreateCannedReplyRequest = z.infer<typeof CreateCannedReplyRequest>;

/** Attachments: up to this size each. */
export const TICKET_FILE_MAX_BYTES = 10 * 1024 * 1024;
