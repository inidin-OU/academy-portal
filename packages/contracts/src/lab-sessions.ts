import { z } from "zod";
import { LAB_FILE_NAME } from "./labs";
import type { EnvPreviewKind } from "./environments";

/**
 * Lab sessions on demand (ADR 0184): a project in an environment runs in a session on a lab node
 * while its person works. The lab page stays the one way in; the session is its backend. The
 * session never holds the only copy: files live in the project, and come back from the node when
 * it stops.
 */

/** A session without input, actions or preview requests for this long is stopped (its files saved). */
export const LAB_SESSION_IDLE_MS = 15 * 60_000;
/** The longest a session runs at a stretch. */
export const LAB_SESSION_MAX_MS = 4 * 60 * 60_000;
export const LAB_SESSION_MAX_FILES = 500;
export const LAB_SESSION_MAX_BYTES = 10 * 1024 * 1024;

/** A project in an environment holds more than an exercise: up to 500 text files and 10 MB. */
export const LabSessionFiles = z
  .record(z.string().regex(LAB_FILE_NAME), z.string().max(1024 * 1024))
  .superRefine((files, ctx) => {
    if (Object.keys(files).length > LAB_SESSION_MAX_FILES)
      ctx.addIssue({ code: "custom", message: `at most ${LAB_SESSION_MAX_FILES} files` });
    const bytes = Object.values(files).reduce((n, text) => n + new TextEncoder().encode(text).length, 0);
    if (bytes > LAB_SESSION_MAX_BYTES)
      ctx.addIssue({ code: "custom", message: "the files are larger than 10 MB together" });
  });

export const labSessionStatuses = ["starting", "running", "stopping", "stopped", "failed"] as const;
export type LabSessionStatus = (typeof labSessionStatuses)[number];

/** What a project in an environment shows of it. */
export interface LabProjectEnvironment {
  environmentId: string;
  versionId: string;
  version: number;
  title: string;
  image: string;
  imageReady: boolean;
  preview: { kind: EnvPreviewKind; port?: number };
  /** The buttons, by English key; the lab shows them translated. */
  actions: string[];
  /** Whether it has Git, so the project can be linked to a repository (ADR 0195). */
  git: boolean;
  /** Its sessions have an AI agent's model bridge (the workplace lab, ADR 0548, 0550): the page tells about the AI. */
  modelBridge?: boolean;
}

/** Links a lab project to one of its owner's repositories, or (null) unlinks it (ADR 0195). */
export const LinkLabGitRequest = z.object({ repoId: z.uuid().nullable() });
export type LinkLabGitRequest = z.input<typeof LinkLabGitRequest>;

/** What syncing a session's pushes did to the repository. */
export interface LabGitSync {
  updated: { ref: string; kind: "new" | "fast-forward" | "forced" | "deleted" }[];
  rejected: { ref: string; reason: string }[];
  message: string;
}

export interface LabSessionView {
  id: string;
  projectId: string;
  status: LabSessionStatus;
  startedAt: string;
  lastActiveAt: string;
  stoppedAt: string | null;
  /** idle, time, lab_time (the learner's lab time ran out, ADR 0215), stopped, node_lost, failed */
  stopReason: string | null;
  error: string | null;
}

/**
 * A learner's lab time (ADR 0215): what a course plans with a buffer, or what a class's trainers
 * give each participant. allowedMinutes null: no limit.
 */
export interface LabTimeView {
  allowedMinutes: number | null;
  usedMinutes: number;
  source: "course" | "class" | null;
}

export const RunLabActionParams = z.object({ id: z.uuid(), action: z.string().regex(/^[a-z][a-z0-9-]{0,29}$/) });

export interface LabActionResult {
  action: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
}

/** The first frame of the session shell's WebSocket. */
export const LabSessionShellAuthFrame = z.object({
  token: z.string().min(1),
  /** The learning app's proof of its device key for this socket's address (ADR 0388). */
  dpop: z.string().max(4096).optional(),
  projectId: z.uuid(),
  cols: z.number().int().min(10).max(500).default(80),
  rows: z.number().int().min(4).max(300).default(24),
});

/** The workplace lab's agent: its cost limits when the class sets none (E3 of 02.12.2026, ADR 0550). */
export const LAB_AI_DEFAULT_LIMITS = { sessionEur: 0.5, dayEur: 2 } as const;

/**
 * One call of the lab's agent to its model (ADR 0550), as the agent log shows it to the person and the
 * course's trainers: what went (messages, tools) and what came back (text, tool calls), in OpenAI's form.
 */
export interface LabModelCallView {
  id: number;
  at: string;
  role: "standard" | "fast" | "reasoning";
  /** The provider's model that answered. */
  model: string;
  stream: boolean;
  status: "ok" | "error";
  /** Why it failed, as a code (provider_rejected, provider_unavailable …). */
  errorCode: string | null;
  inputTokens: number;
  outputTokens: number;
  toolCalls: number;
  costEur: number;
  /** The model had no prices: its cost is the platform's estimate. */
  costEstimated: boolean;
  latencyMs: number;
  /** `{ messages, tools }` as sent; null when it can't be opened. */
  request: unknown;
  /** The chat completion, or `{ error }`; null when it can't be opened. */
  response: unknown;
  /** Its key is gone (shredded) or can't be reached now. */
  unreadable: boolean;
}

export interface LabModelLogView {
  calls: LabModelCallView[];
  /** All of the project's calls: how many and what they cost. */
  total: { calls: number; costEur: number };
  /** The id to ask with as `before` for older calls; null at the first. */
  next: number | null;
}

/** One check of a workplace lab scenario, as the class overview shows it (ADR 0554). */
export interface WorkplaceCheckView {
  key: string;
  title: string;
  passed: boolean;
  message: string;
}

/** A learner's copy of a class's workplace lab task, for its trainers (ADR 0554). */
export interface ClassWorkplaceRow {
  projectId: string;
  taskId: string;
  taskTitle: string;
  learnerName: string;
  /** Whether a session runs now. */
  running: boolean;
  /** Checked now: the scenario's checks; null when not checked (no session, or not asked for). */
  checks: WorkplaceCheckView[] | null;
  /** Why the checks couldn't be read. */
  checkError: string | null;
  /** The newest stored check run (ADR 0557); null before the first. */
  last: { at: string; ok: boolean; passed: number; total: number } | null;
  /** Events waiting for the learner's next session (ADR 0557). */
  queued: number;
}

export interface ClassWorkplaceView {
  rows: ClassWorkplaceRow[];
  /** When the checks were read; null for the list alone. */
  checkedAt: string | null;
}

/** The manual events of the class's workplace scenario, read from a running session (ADR 0554). */
export interface ClassWorkplaceEventsView {
  events: { name: string; title: string }[];
  /** Running workplace sessions of the class. */
  sessions: number;
  /** Why no events could be read (no session running, or the app answered with an error). */
  reason: string | null;
  /** With no session running: when this list was last read from a session of the class (kept 7 days); else null. */
  seenAt: string | null;
}

export const workplaceEventOutcomes = ["fired", "no_session", "failed", "queued", "already_queued"] as const;

/** Sending a class event (ADR 0554); `queue`: keep it for learners without a running session (ADR 0557). */
export const FireWorkplaceEventRequest = z.object({ queue: z.boolean().default(false) }).strict();
export type FireWorkplaceEventRequest = z.infer<typeof FireWorkplaceEventRequest>;
export interface ClassWorkplaceFireView {
  event: string;
  results: {
    projectId: string;
    learnerName: string;
    taskTitle: string;
    outcome: (typeof workplaceEventOutcomes)[number];
    reason: string | null;
  }[];
}

export const workplaceCheckTriggers = ["class", "learner", "milestone"] as const;
export type WorkplaceCheckTrigger = (typeof workplaceCheckTriggers)[number];

/** One stored run of a learner's workplace scenario checks (ADR 0557). */
export interface WorkplaceCheckRunView {
  id: number;
  at: string;
  trigger: WorkplaceCheckTrigger;
  /** Who started it (a trainer, or the learner with a milestone check); null when no longer known. */
  by: string | null;
  milestoneKey: string | null;
  scenario: string;
  /** Whether the checks could be read; error says why not. */
  ok: boolean;
  error: string | null;
  passed: number;
  total: number;
  results: WorkplaceCheckView[];
  /**
   * The checks whose result differs from the run before (new ones included), as they are now; null for the
   * oldest kept run or when either run couldn't read the checks.
   */
  changes: { key: string; title: string; passed: boolean }[] | null;
}

export const workplaceQueuedStatuses = ["queued", "fired", "failed", "dropped", "expired", "cancelled"] as const;
export type WorkplaceQueuedStatus = (typeof workplaceQueuedStatuses)[number];

/** A class event kept for a learner's next session (ADR 0557). */
export interface WorkplaceQueuedEventView {
  id: string;
  name: string;
  title: string;
  status: WorkplaceQueuedStatus;
  reason: string | null;
  by: string | null;
  createdAt: string;
  expiresAt: string;
  doneAt: string | null;
}

/** A learner's workplace history: check runs newest first, and the class events kept for them (ADR 0557). */
export interface WorkplaceHistoryView {
  runs: WorkplaceCheckRunView[];
  /** The id to ask with as `before` for older runs; null at the oldest. */
  next: number | null;
  queued: WorkplaceQueuedEventView[];
}
