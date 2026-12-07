import { z } from "zod";
import type { TrainingState } from "./teams";

export const TrainingReportRequest = z
  .object({
    kind: z.enum(["overdue", "expiring", "compliance"]),
    groupBy: z.enum(["team", "department", "manager"]).default("team"),
    days: z.number().int().min(1).max(365).default(30),
    teamId: z.uuid().optional(),
    courseId: z.uuid().optional(),
    department: z.string().trim().min(1).max(200).optional(),
    from: z.iso.date().optional(),
    until: z.iso.date().optional(),
  })
  .strict()
  .refine((v) => !v.from || !v.until || v.from <= v.until, {
    message: "from must not be after until",
    path: ["until"],
  });
export type TrainingReportRequest = z.input<typeof TrainingReportRequest>;
export type TrainingReportSettings = z.output<typeof TrainingReportRequest>;
export interface TrainingReportRow {
  requirementId: string;
  userId: string;
  name: string;
  email: string;
  teamId: string;
  team: string;
  courseId: string;
  course: string;
  department: string | null;
  location: string | null;
  managerId: string | null;
  manager: string | null;
  state: TrainingState;
  dueAt: string | null;
  completedAt: string | null;
  validUntil: string | null;
  /** The person's zone (ADR 0535 addendum Z6): their deadlines end at 24:00 there; the web shows them in it. */
  timeZone: string;
}
export interface TrainingReportGroup {
  key: string;
  label: string | null;
  total: number;
  done: number;
  open: number;
  overdue: number;
  /** 0..1, based on person × mandatory requirement assignments, not distinct people. */
  completionRate: number;
}
export interface TrainingReport {
  generatedAt: string;
  settings: TrainingReportSettings;
  rows: TrainingReportRow[];
  groups: TrainingReportGroup[];
  counts: { total: number; done: number; open: number; overdue: number };
}
export interface TrainingReportOptions {
  teams: { id: string; name: string }[];
  courses: { id: string; name: string }[];
  departments: string[];
}
export const ReportSubscriptionRequest = z
  .object({
    name: z.string().trim().min(1).max(120),
    report: TrainingReportRequest,
    cadence: z.enum(["weekly", "monthly"]),
    enabled: z.boolean().default(true),
  })
  .strict();
export type ReportSubscriptionRequest = z.input<typeof ReportSubscriptionRequest>;
export interface ReportSubscription {
  id: string;
  name: string;
  report: TrainingReportSettings;
  cadence: "weekly" | "monthly";
  enabled: boolean;
  nextRunAt: string;
  lastSentAt: string | null;
  lastError: "delivery_failed" | "access_revoked" | null;
}
