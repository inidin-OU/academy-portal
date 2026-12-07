import { z } from "zod";
import type { MentoringPackage } from "./mentoring";

// ── Team hubs ──────────────────────────────────────────────────────────────

export const HubRole = z.enum(["owner", "editor", "viewer"]);
export type HubRole = z.infer<typeof HubRole>;

export const CreateHubRequest = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(2000).default(""),
  courseId: z.uuid().optional(),
});
export type CreateHubRequest = z.input<typeof CreateHubRequest>;

/** Someone by email, or (from a class or course they share with me) by id. */
export const AddHubMemberRequest = z
  .object({
    email: z.email().optional(),
    userId: z.uuid().optional(),
    role: HubRole.exclude(["owner"]).default("editor"),
  })
  .refine((v) => Boolean(v.email) !== Boolean(v.userId), "give an email or a person");
export type AddHubMemberRequest = z.input<typeof AddHubMemberRequest>;

export interface HubSummary {
  id: string;
  name: string;
  description: string;
  courseId: string | null;
  myRole: HubRole | null;
  memberCount: number;
  updatedAt: string;
}

export interface HubMember {
  userId: string;
  name: string;
  email: string;
  role: HubRole;
}

export const collabDocKinds = ["doc", "board", "code"] as const;
export const CollabDocKind = z.enum(collabDocKinds);
export type CollabDocKind = z.infer<typeof CollabDocKind>;

export const labLanguages = ["python", "javascript", "go", "java", "powershell", "php", "cobol"] as const;
export const LabLanguage = z.enum(labLanguages);
export type LabLanguage = z.infer<typeof LabLanguage>;
/** Languages whose labs may have unit tests in the learner's own process; every language has input/output tests. */
export const labUnitTestLanguages: readonly LabLanguage[] = ["python", "javascript"];
/** Display names of the lab languages (proper names, the same in every UI language). */
export const labLanguageNames: Record<LabLanguage, string> = {
  python: "Python",
  javascript: "JavaScript",
  go: "Go",
  java: "Java",
  powershell: "PowerShell",
  php: "PHP",
  cobol: "COBOL",
};

export const CreateCollabDocRequest = z.object({
  kind: CollabDocKind,
  title: z.string().min(1).max(200),
  language: LabLanguage.optional(),
});
export type CreateCollabDocRequest = z.input<typeof CreateCollabDocRequest>;

export interface CollabDoc {
  id: string;
  hubId: string;
  kind: CollabDocKind;
  title: string;
  language: LabLanguage | null;
  createdBy: string;
  updatedAt: string;
}

export interface HubDetail extends HubSummary {
  members: HubMember[];
  docs: CollabDoc[];
}

/**
 * Collaborative document sync (HLD §11.3) at `/v1/collab/:docId`.
 * The first frame is text: `{"op":"auth","token":"…"}`; the server answers
 * `{"op":"ready","role":…}` and from then on frames are binary y-protocols
 * messages, the first byte being the message type below.
 */
export const COLLAB_MSG_SYNC = 0;
export const COLLAB_MSG_AWARENESS = 1;
export type CollabServerFrame =
  { op: "ready"; role: HubRole; docId: string } | { op: "error"; code: string; message: string };

/** Shared-state layout of each document kind, so every client reads the same structure. */
export const COLLAB_FIELDS = {
  /** Markdown text of a doc, the source of a code doc. */
  text: "text",
  /** Board items: id → BoardItem. */
  items: "items",
} as const;

export interface BoardItem {
  type: "note" | "rect" | "ellipse" | "arrow";
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  color?: string;
  /** Arrows connect two items. */
  from?: string;
  to?: string;
}

// ── Labs (code sandboxes + auto-grading) ──────────────────────────────────

/** One input/output test: the program gets `stdin` and must print `expected`, compared outside the sandbox. */
export const LabIoTest = z.object({
  name: z.string().trim().min(1).max(200),
  stdin: z.string().max(100_000).default(""),
  expected: z.string().max(100_000),
});
export type LabIoTest = z.infer<typeof LabIoTest>;

export const LabContent = z
  .object({
    language: LabLanguage,
    instructions: z.string().max(20_000).default(""),
    starterCode: z.string().max(50_000).default(""),
    /**
     * Hidden unit tests, never sent to learners (Python and JavaScript only). Python: `def test_…():`
     * functions using assert, with the learner's code importable as `solution`. JavaScript:
     * `test("name", () => …)` calls using `assert`, with the learner's exports available as `solution`.
     */
    tests: z.string().max(50_000).default(""),
    /** Hidden input/output tests, never sent to learners; they work for every language. */
    ioTests: z.array(LabIoTest).max(20).default([]),
    /** Per run; each input/output test is a run of its own. Compiling Go or Java takes a few seconds. */
    timeoutMs: z.number().int().min(500).max(30_000).default(5000),
  })
  .refine((lab) => labUnitTestLanguages.includes(lab.language) || lab.tests.trim() === "", {
    message: "unit tests exist for Python and JavaScript only; use input/output tests",
    path: ["tests"],
  });
export type LabContent = z.infer<typeof LabContent>;
export type PublicLabContent = Omit<LabContent, "tests" | "ioTests"> & { testCount: number };

export const CreateLabRunRequest = z.object({
  code: z.string().max(100_000),
  mode: z.enum(["run", "submit"]).default("run"),
  /** What the program reads on standard input in a free run (submissions use the tests' input). */
  stdin: z.string().max(100_000).optional(),
});
export type CreateLabRunRequest = z.input<typeof CreateLabRunRequest>;

export const RunCodeRequest = z.object({
  code: z.string().max(100_000),
  language: LabLanguage,
  stdin: z.string().max(100_000).optional(),
});

/** What this server's sandbox can run (`GET /v1/labs/runtime`). */
export interface LabRuntime {
  languages: LabLanguage[];
  /** Whether free learners (from the public catalogue) may run code here. */
  externalLearners: boolean;
}

/**
 * A request to a PHP project's built-in web server during a run (ADR 0177): the server starts with
 * the project, the requests go in order (cookies carry over, so a session holds), then it stops.
 */
export const LabHttpRequest = z.object({
  method: z.enum(["GET", "POST"]).default("GET"),
  /** Path and query, as after the host in a browser's address bar. */
  path: z
    .string()
    .trim()
    .max(500)
    .regex(/^\/[^\s#]*$/),
  /** The fields of a POST, sent as a form sends them. */
  form: z.record(z.string().max(100), z.string().max(10_000)).optional(),
});
export type LabHttpRequest = z.infer<typeof LabHttpRequest>;
export const LAB_HTTP_MAX_REQUESTS = 10;

/** What the web server answered; the body is capped. */
export interface LabHttpResponse {
  method: string;
  path: string;
  status: number;
  contentType: string;
  /** Where a redirect points. */
  location: string;
  body: string;
}

export interface LabTestResult {
  name: string;
  passed: boolean;
  message: string;
}

export interface LabRun {
  id: string;
  mode: "run" | "submit";
  language: LabLanguage;
  status: "queued" | "running" | "done" | "error";
  learningObjectId: string | null;
  docId: string | null;
  projectId: string | null;
  taskId: string | null;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number | null;
  tests: LabTestResult[];
  /** The web server's answers, when the run requested pages (PHP projects). */
  http: LabHttpResponse[];
  score: number | null;
  passed: boolean | null;
  createdAt: string;
}

// ── Human mentoring & booking ─────────────────────────────────────────────

export const UpdateMentorProfileRequest = z.object({
  headline: z.string().max(200).default(""),
  bio: z.string().max(4000).default(""),
  expertise: z.array(z.string().min(1).max(64)).max(30).default([]),
  active: z.boolean().default(true),
  /** Appointments only with a package (bought or free) of the mentor. */
  requiresPackage: z.boolean().default(false),
});
export type UpdateMentorProfileRequest = z.input<typeof UpdateMentorProfileRequest>;

export const CreateSlotsRequest = z.object({
  startsAt: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().min(15).max(180).default(30),
  /** Consecutive slots of the same length, back to back. */
  count: z.number().int().min(1).max(16).default(1),
});
export type CreateSlotsRequest = z.input<typeof CreateSlotsRequest>;

export interface MentorSlot {
  id: string;
  startsAt: string;
  endsAt: string;
  booked: boolean;
}

export interface MentorProfile {
  userId: string;
  name: string;
  headline: string;
  bio: string;
  expertise: string[];
  active: boolean;
  requiresPackage: boolean;
}

export interface MentorListing extends MentorProfile {
  /** Profile photo (relative to the API), or null. */
  avatarUrl: string | null;
  freeSlots: MentorSlot[];
  /** The mentor's packages on offer. */
  packages: MentoringPackage[];
  /** Appointments the viewer still holds with this mentor (from packages). */
  credits: number;
  /** Ranking for the viewing learner: expertise that covers their weak skills. */
  match: { score: number; covers: string[] };
}

export const BookSlotRequest = z.object({ slotId: z.uuid(), topic: z.string().min(1).max(500) });
export type BookSlotRequest = z.infer<typeof BookSlotRequest>;

export const SessionNotesRequest = z.object({
  goals: z.string().max(4000).default(""),
  discussed: z.string().max(8000).default(""),
  actionItems: z.array(z.string().min(1).max(500)).max(20).default([]),
});
export type SessionNotes = z.infer<typeof SessionNotesRequest>;

export interface Booking {
  id: string;
  mentor: { id: string; name: string };
  learner: { id: string; name: string };
  topic: string;
  startsAt: string;
  endsAt: string;
  status: "booked" | "cancelled" | "completed";
  liveSessionId: string;
  /** The mentoring workspace of the two. */
  workspaceId: string;
  notes: SessionNotes | null;
}
