import { z } from "zod";

export const EvidenceKind = z.enum(["course", "program", "external", "import"]);
export type EvidenceKind = z.infer<typeof EvidenceKind>;
export const EvidenceStatus = z.enum(["submitted", "approved", "rejected"]);
export type EvidenceStatus = z.infer<typeof EvidenceStatus>;

const fields = {
  title: z.string().trim().min(1).max(240),
  provider: z.string().trim().min(1).max(240),
  completedOn: z.iso.date(),
  validUntil: z.iso.date().nullable().default(null),
  passed: z.boolean().default(true),
  score: z.number().min(0).max(1).nullable().default(null),
};
export const CreateEvidenceRequest = z.object({
  ...fields,
  userId: z.uuid().optional(),
  source: z.string().trim().min(1).max(120).optional(),
  recordId: z.uuid().optional(),
  file: z.object({ name: z.string().trim().min(1).max(240), contentBase64: z.string().max(14_000_000) }).optional(),
});
export type CreateEvidenceRequest = z.input<typeof CreateEvidenceRequest>;
export const ReviewEvidenceRequest = z
  .object({
    status: z.enum(["approved", "rejected"]),
    reason: z.string().trim().min(1).max(2000),
    recordId: z.uuid().optional(),
  })
  .refine((v) => v.status !== "rejected" || !v.recordId, { message: "rejected evidence cannot fulfil a round" });
export type ReviewEvidenceRequest = z.infer<typeof ReviewEvidenceRequest>;
export const CreditEvidenceRequest = z.object({ recordId: z.uuid() });
export const EvidenceImportRow = z
  .object({
    ...fields,
    title: fields.title.optional(),
    externalId: z.string().trim().min(1).max(160),
    email: z.email().transform((s) => s.toLowerCase()),
    requirementId: z.uuid().optional(),
    courseId: z.uuid().optional(),
  })
  .refine((v) => !!(v.title || v.requirementId || v.courseId), { message: "title or course assignment required" });
export const ImportEvidenceRequest = z.object({
  source: z.string().trim().min(1).max(120),
  rows: z.array(z.unknown()).min(1).max(500),
  dryRun: z.boolean().default(true),
});
export type ImportEvidenceRequest = z.input<typeof ImportEvidenceRequest>;
export interface EvidenceImportResult {
  dryRun: boolean;
  applied: boolean;
  rows: { row: number; externalId: string; error: string | null; skipped: boolean }[];
}
export interface ExternalEvidence {
  id: string;
  userId: string;
  person: string;
  title: string;
  provider: string;
  completedOn: string;
  validUntil: string | null;
  passed: boolean;
  score: number | null;
  status: EvidenceStatus;
  kind: "external" | "import";
  source: string;
  externalId: string | null;
  fileName: string | null;
  fileBytes: number | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewer: string | null;
  reason: string | null;
  recordId: string | null;
  canReview: boolean;
}
export interface EvidenceEvent {
  id: string;
  action: "submitted" | "approved" | "rejected" | "imported" | "credited";
  actor: string;
  reason: string | null;
  recordId: string | null;
  createdAt: string;
}
export interface EvidenceOptions {
  admin: boolean;
  people: { id: string; name: string; email: string }[];
  rounds: { id: string; userId: string; course: string; team: string; openedOn: string }[];
  requirements: { id: string; courseId: string; course: string; team: string }[];
}
