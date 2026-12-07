import { z } from "zod";

export const RetentionCategory = z.enum([
  "records",
  "attemptContents",
  "recordings",
  "chat",
  "externalEvidence",
  "usageLogs",
]);
export type RetentionCategory = z.infer<typeof RetentionCategory>;
const days = z.number().int().min(1).max(36500).nullable();
export const RetentionConfig = z.object({
  enabled: z.boolean(),
  days: z.object({
    records: days,
    attemptContents: days,
    recordings: days,
    chat: days,
    externalEvidence: days,
    usageLogs: z.number().int().min(32).max(36500).nullable(),
  }),
});
export type RetentionConfig = z.infer<typeof RetentionConfig>;
export const RetentionPreviewInput = z.object({ config: RetentionConfig, expectedRevision: z.number().int().min(0) });
export const SaveRetention = RetentionPreviewInput.extend({ previewId: z.uuid(), confirm: z.literal(true) });
export const RetentionHoldInput = z.object({
  category: RetentionCategory.nullable(),
  reason: z.string().trim().min(3).max(1000),
});
export interface RetentionHold {
  id: string;
  category: RetentionCategory | null;
  reason: string;
  createdAt: string;
  releasedAt: string | null;
}
export interface RetentionPreview {
  id: string;
  revision: number;
  expiresAt: string;
  categories: {
    category: RetentionCategory;
    days: number | null;
    eligible: number;
    protected: number;
    held: boolean;
  }[];
}
export interface RetentionState {
  config: RetentionConfig;
  revision: number;
  lastRunAt: string | null;
  holds: RetentionHold[];
  runs: { id: string; startedAt: string; counts: Record<string, number> }[];
  pendingFiles: number;
}
export const defaultRetention: RetentionConfig = {
  enabled: false,
  days: { records: null, attemptContents: null, recordings: null, chat: null, externalEvidence: null, usageLogs: null },
};
