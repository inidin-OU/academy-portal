import { z } from "zod";
import type { PriceVat } from "./vat";
import type { Booking, MentorSlot } from "./collab";
import type { DiagramType } from "./diagrams";

// ── Mentoring workspaces ─────────────────────────────────────────────────────
// One closed space per mentor and mentee. Only the two of them can open it.

export type MentoringRole = "mentor" | "mentee";
export type MentoringWorkspaceStatus = "active" | "archived";

export interface MentoringPerson {
  id: string;
  name: string;
  /** Profile photo (relative to the API), or null. */
  avatarUrl: string | null;
}

export interface MentoringNextSession {
  bookingId: string;
  topic: string;
  startsAt: string;
  endsAt: string;
  liveSessionId: string;
}

export interface MentoringWorkspaceSummary {
  id: string;
  /** Empty: the page names it after the two people. */
  title: string;
  status: MentoringWorkspaceStatus;
  /** The viewer's part in it. */
  role: MentoringRole;
  mentor: MentoringPerson;
  mentee: MentoringPerson;
  nextSession: MentoringNextSession | null;
  /** Appointments that took place (completed, or booked and over). */
  sessionsHeld: number;
  /** Appointments still ahead. */
  sessionsPlanned: number;
  /** Chat messages from the other person the viewer hasn't read. */
  unread: number;
  /** Average progress of the milestones (0–100), or null without milestones. */
  progress: number | null;
  /** The viewer's own open tasks. */
  openTasks: number;
  /** Appointments left from packages; null when the workspace never had one. */
  credits: MentoringCredits | null;
  createdAt: string;
  updatedAt: string;
}

export interface MentoringWorkspace extends MentoringWorkspaceSummary {
  goal: string;
  /** Appointments of the two, newest first. */
  bookings: Booking[];
  /** The mentor's free times, to book the next appointment right here (empty when archived). */
  freeSlots: MentorSlot[];
  /** Whether booking takes an appointment from a package (the mentor asks for one). */
  requiresPackage: boolean;
  purchases: MentoringPurchase[];
  /** The mentor's packages on offer, to book more appointments. */
  packages: MentoringPackage[];
  /** What the packages' prices say about VAT (ADR 0287), from how the organisation set up tax. */
  vat: PriceVat;
  /** A call running right now (video or voice), to join. */
  call: MentoringCall | null;
}

export const UpdateMentoringWorkspaceRequest = z.object({
  title: z.string().trim().max(200).optional(),
  goal: z.string().trim().max(2000).optional(),
  /** Archiving and reopening: the mentor only. */
  status: z.enum(["active", "archived"]).optional(),
});
export type UpdateMentoringWorkspaceRequest = z.input<typeof UpdateMentoringWorkspaceRequest>;

/** Books one of the mentor's free slots for this workspace (by either of the two). */
export const BookInWorkspaceRequest = z.object({ slotId: z.uuid(), topic: z.string().trim().min(1).max(500) });
export type BookInWorkspaceRequest = z.infer<typeof BookInWorkspaceRequest>;

// ── Chat and files ───────────────────────────────────────────────────────────

/** What may be shared in a workspace: the same kinds as in live sessions, up to 50 MB. */
export { LIVE_FILE_TYPES as MENTORING_FILE_TYPES, LIVE_FILE_MAX_BYTES as MENTORING_FILE_MAX_BYTES } from "./live";

export interface MentoringFile {
  id: string;
  name: string;
  sizeBytes: number;
  /** Null once that person's account is gone. */
  uploadedBy: string | null;
  createdAt: string;
  /** Made by a model: its uploader said so, or its Content Credentials do (ADR 0317). Absent: not known to be. */
  aiGenerated?: boolean;
}

export interface MentoringMessage {
  id: string;
  authorId: string | null;
  /** Empty when deleted, or for a message that only carries a file. */
  body: string;
  /** The attached file; null if none, or if it was removed since. */
  file: MentoringFile | null;
  /** The message had a file that was removed. */
  fileRemoved: boolean;
  deleted: boolean;
  createdAt: string;
}

export interface MentoringMessagePage {
  /** Oldest first. */
  messages: MentoringMessage[];
  /** Older messages exist: ask again with `before` = the first message's time. */
  hasMore: boolean;
}

export const SendMentoringMessageRequest = z
  .object({
    body: z.string().trim().max(4000).default(""),
    fileId: z.uuid().optional(),
  })
  .refine((m) => m.body.length > 0 || m.fileId, { message: "write something or attach a file" });
export type SendMentoringMessageRequest = z.input<typeof SendMentoringMessageRequest>;

/** Pushed to both members' user topic. */
export type MentoringEvent =
  | { kind: "mentoring.message"; workspaceId: string; message: MentoringMessage }
  | { kind: "mentoring.typing"; workspaceId: string; userId: string }
  | { kind: "mentoring.read"; workspaceId: string; userId: string; at: string }
  | { kind: "mentoring.files"; workspaceId: string }
  | { kind: "mentoring.workspace"; workspaceId: string }
  | { kind: "mentoring.plan"; workspaceId: string }
  | { kind: "mentoring.courses"; workspaceId: string }
  | {
      kind: "mentoring.library";
      workspaceId: string;
      changed?: { kind: MentoringLibraryKind; id: string; by: string };
    };

// ── Tasks and milestones ─────────────────────────────────────────────────────

export interface MentoringTask {
  id: string;
  title: string;
  notes: string;
  /** The mentor or the mentee. */
  assigneeId: string;
  milestoneId: string | null;
  /** A calendar day (YYYY-MM-DD), or null. */
  dueOn: string | null;
  done: boolean;
  /** Not done and its day has passed for the person it is for, in their zone (ADR 0535 W2, addendum Z6). */
  overdue: boolean;
  doneAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface MentoringMilestone {
  id: string;
  title: string;
  description: string;
  dueOn: string | null;
  position: number;
  /** Set when the mentor marked it reached by hand. */
  completedAt: string | null;
  /** 0–100: 100 once reached, otherwise the share of its tasks that are done. */
  progress: number;
}

export interface MentoringPlan {
  milestones: MentoringMilestone[];
  tasks: MentoringTask[];
}

const DueOn = z.iso.date().nullable().optional();

/** New task: either of the two adds one, for themselves or the other. */
export const CreateMentoringTaskRequest = z.object({
  title: z.string().trim().min(1).max(200),
  notes: z.string().trim().max(2000).default(""),
  assigneeId: z.uuid(),
  milestoneId: z.uuid().nullable().optional(),
  dueOn: DueOn,
});
export type CreateMentoringTaskRequest = z.input<typeof CreateMentoringTaskRequest>;

export const UpdateMentoringTaskRequest = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  notes: z.string().trim().max(2000).optional(),
  assigneeId: z.uuid().optional(),
  milestoneId: z.uuid().nullable().optional(),
  dueOn: DueOn,
  done: z.boolean().optional(),
});
export type UpdateMentoringTaskRequest = z.input<typeof UpdateMentoringTaskRequest>;

/** Milestones: the mentor sets them. */
export const CreateMentoringMilestoneRequest = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).default(""),
  dueOn: DueOn,
});
export type CreateMentoringMilestoneRequest = z.input<typeof CreateMentoringMilestoneRequest>;

export const UpdateMentoringMilestoneRequest = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  dueOn: DueOn,
  /** Reached by hand (true) or back to counting its tasks (false). */
  done: z.boolean().optional(),
  /** Moves it before (-1) or after (+1) its neighbour. */
  move: z.union([z.literal(-1), z.literal(1)]).optional(),
});
export type UpdateMentoringMilestoneRequest = z.input<typeof UpdateMentoringMilestoneRequest>;

// ── Courses ──────────────────────────────────────────────────────────────────

export interface MentoringCourseRef {
  id: string;
  title: string;
  /** Cover picture (relative to the API), or null. */
  coverUrl: string | null;
}

/** A course one of the two should complete, with how far they are (nothing else of their learning). */
export interface MentoringCourseAssignment {
  id: string;
  course: MentoringCourseRef;
  assigneeId: string;
  milestoneId: string | null;
  dueOn: string | null;
  /** "suggested": proposed by the mentee, counts once the mentor assigns it. */
  status: "assigned" | "suggested";
  /** 0–100: share of the course's items completed. */
  progress: number;
  lastActivityAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

/** The mentor assigns (and enrols the person); the mentee suggests. */
export const AssignMentoringCourseRequest = z.object({
  courseId: z.uuid(),
  assigneeId: z.uuid(),
  milestoneId: z.uuid().nullable().optional(),
  dueOn: z.iso.date().nullable().optional(),
});
export type AssignMentoringCourseRequest = z.input<typeof AssignMentoringCourseRequest>;

/** The mentor only: milestone, due date, or turning a suggestion into an assignment. */
export const UpdateMentoringCourseRequest = z.object({
  milestoneId: z.uuid().nullable().optional(),
  dueOn: z.iso.date().nullable().optional(),
  assign: z.literal(true).optional(),
});
export type UpdateMentoringCourseRequest = z.input<typeof UpdateMentoringCourseRequest>;

// ── Documents, whiteboards and diagrams ──────────────────────────────────────

export type MentoringLibraryKind = "doc" | "whiteboard" | "diagram";

export interface MentoringLibraryItem {
  kind: MentoringLibraryKind;
  id: string;
  title: string;
  /** For diagrams: mind map, flowchart, Kanban and so on. */
  diagramType: DiagramType | null;
  createdBy: string | null;
  updatedAt: string;
}

/** A shared document is written together live (as in groups), a whiteboard or diagram is saved as it changes. */
export const CreateMentoringDocRequest = z.object({ title: z.string().trim().min(1).max(200) });
export type CreateMentoringDocRequest = z.input<typeof CreateMentoringDocRequest>;

// ── Packages and payment ─────────────────────────────────────────────────────

export interface MentoringPackage {
  id: string;
  mentorId: string;
  title: string;
  description: string;
  /** Appointments in the package. */
  sessions: number;
  /** Null: free. Only admins set prices. */
  priceCents: number | null;
  currency: string;
  /** Days to book the appointments after buying; null: no limit. */
  validDays: number | null;
  active: boolean;
}

export const MentoringPackageRequest = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).default(""),
  sessions: z.number().int().min(1).max(50),
  priceCents: z.number().int().min(50).max(10_000_000).nullable().default(null),
  currency: z
    .string()
    .regex(/^[a-z]{3}$/)
    .default("eur"),
  validDays: z.number().int().min(1).max(730).nullable().default(null),
  active: z.boolean().default(true),
});
export type MentoringPackageRequest = z.input<typeof MentoringPackageRequest>;

/** Appointments the workspace holds from packages. */
export interface MentoringPurchase {
  id: string;
  title: string;
  sessionsTotal: number;
  sessionsUsed: number;
  validUntil: string | null;
  status: "active" | "refunded";
  createdAt: string;
}

export interface MentoringCredits {
  /** Appointments still to book from active, valid packages. */
  remaining: number;
  total: number;
  /** The soonest end of an active package with appointments left. */
  validUntil: string | null;
}

/** Buying a package: free ones open the workspace at once, paid ones go to the checkout. */
export type BuyMentoringPackageResponse =
  { workspaceId: string; checkoutUrl?: undefined } | { checkoutUrl: string; workspaceId?: undefined };

export interface MentoringOrderStatus {
  status: "pending" | "paid" | "expired" | "refunded" | "failed";
  /** Once paid: the workspace the appointments went to. */
  workspaceId: string | null;
}

// ── Calls ────────────────────────────────────────────────────────────────────

export type MentoringCallMode = "video" | "voice";

/** Calls the other one now: opens the workspace's call room (or the running one) and rings. */
export const StartMentoringCallRequest = z.object({ mode: z.enum(["video", "voice"]).default("video") });
export type StartMentoringCallRequest = z.input<typeof StartMentoringCallRequest>;

export interface MentoringCall {
  /** The live room of the call. */
  sessionId: string;
  startedAt: string;
}

/** Pushed to the person called (and back to the caller when declined). */
export type MentoringCallEvent =
  | {
      kind: "mentoring.call";
      workspaceId: string;
      sessionId: string;
      mode: MentoringCallMode;
      from: { id: string; name: string };
    }
  | { kind: "mentoring.call.declined"; workspaceId: string; sessionId: string; by: string };
