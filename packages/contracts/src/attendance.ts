import { z } from "zod";
import type { LiveSession } from "./live.js";

export const SessionContent = z
  .object({
    sessionIds: z.array(z.uuid()).max(52).default([]),
    seriesId: z.uuid().nullable().default(null),
  })
  .refine((v) => (v.seriesId ? v.sessionIds.length === 0 : v.sessionIds.length > 0), "choose dates or one series");
export const AttendanceMarkRequest = z.object({
  status: z.enum(["present", "absent", "excused"]),
  minutes: z.number().int().min(0).max(1440),
  note: z.string().trim().min(1).max(2000),
  revision: z.number().int().min(0),
  confirmRevocation: z.boolean().optional(),
});
export type AttendanceMarkRequest = z.infer<typeof AttendanceMarkRequest>;
export interface AttendanceRow {
  userId: string;
  name: string;
  observedMinutes: number;
  source: "livekit" | "heartbeat" | "manual";
  suggested: "present" | "absent";
  status: AttendanceMarkRequest["status"] | null;
  minutes: number | null;
  note: string | null;
  revision: number;
  credited: boolean;
  confirmedBy: string | null;
  confirmedAt: string | null;
}
export interface AttendanceSheet {
  session: LiveSession;
  canConfirm: boolean;
  rows: AttendanceRow[];
}
export interface SessionLesson {
  sessions: LiveSession[];
  bookedSessionId: string | null;
}
