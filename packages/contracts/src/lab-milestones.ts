import { z } from "zod";
import { KitTest, type KitTestAdapter } from "./kits";
import { LabSessionFiles } from "./lab-sessions";

/**
 * Milestones of lab projects (ADR 0190): what a project in a lab environment should do at each
 * step, checked by its tests in the session; a passed check keeps a checkpoint to go back to.
 */

export const LabMilestoneKey = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);

export const LabMilestoneInput = z.object({
  key: LabMilestoneKey,
  title: z.string().trim().min(1).max(200),
  goal: z.string().trim().max(2000).default(""),
  tests: z.array(KitTest).max(30).default([]),
  /** The time it is planned to take; a course project's lab time is their sum with a buffer (ADR 0215). */
  minutes: z.number().int().min(1).max(6000).optional(),
  /** The project's files once the milestone is done: the reference a control run checks (ADR 0192). */
  reference: LabSessionFiles.optional(),
});

/** The project's milestones in their order, replacing the ones before (keys stay, checkpoints with them). */
export const SetLabMilestonesRequest = z.object({ milestones: z.array(LabMilestoneInput).max(30) });
export type SetLabMilestonesRequest = z.input<typeof SetLabMilestonesRequest>;

export interface LabCheckResult {
  key: string;
  title: string;
  adapter: KitTestAdapter;
  passed: boolean;
  /** Why it failed, in a line (missing text, wrong status, failing test names). */
  detail: string | null;
  /** What the check saw, shortened. */
  output: string;
}

export interface LabMilestoneCheck {
  id: string;
  milestone: string;
  passed: boolean;
  results: LabCheckResult[];
  at: string;
  /** Set when the check passed and kept a checkpoint. */
  checkpointId: string | null;
  /** A linked project's milestone tag on its last commit (ADR 0195), or why there is none. */
  git?: { tag: string | null; note: string | null };
}

export interface LabMilestoneView {
  key: string;
  title: string;
  goal: string;
  position: number;
  tests: number;
  minutes: number | null;
  /** Whether a reference solution is set (for control runs). */
  reference: boolean;
  lastCheck: { passed: boolean; at: string } | null;
  checkpoint: { id: string; at: string; withData: boolean } | null;
}

// ── Play-through runs (ADR 0192) ──

export const labPlaythroughKinds = ["control", "agent"] as const;
export type LabPlaythroughKind = (typeof labPlaythroughKinds)[number];

export const StartLabPlaythroughRequest = z.object({
  projectId: z.uuid(),
  /** control: each milestone's reference solution must fail before and pass after; agent: a model works through it. */
  kind: z.enum(labPlaythroughKinds),
  /** agent: tries per milestone. */
  attempts: z.number().int().min(1).max(5).default(3),
  /** agent: euros the run may spend on the platform's AI; it waits there. */
  costCap: z.number().min(0).max(20).default(0),
});
export type StartLabPlaythroughRequest = z.input<typeof StartLabPlaythroughRequest>;

export interface LabPlaythroughMilestone {
  key: string;
  title: string;
  passed: boolean | null;
  attempts: number;
  /** control: the check before the reference was applied (it should fail). */
  before: "failed" | "passed" | null;
  checkId: string | null;
  /** The run project's checkpoint: the reference state of this milestone. */
  checkpointId: string | null;
  note: string | null;
}

export interface LabPlaythroughView {
  id: string;
  projectId: string;
  runProjectId: string | null;
  kind: LabPlaythroughKind;
  status: "queued" | "running" | "waiting" | "passed" | "failed" | "cancelled";
  waitReason: string | null;
  attempts: number;
  costEur: number;
  costCapEur: number;
  milestones: LabPlaythroughMilestone[];
  log: { at: string; note: string }[];
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}
