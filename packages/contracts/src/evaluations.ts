import { z } from "zod";

export const EvaluationQuestion = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  label: z.string().trim().min(1).max(500),
  kind: z.enum(["scale", "text"]),
});
export type EvaluationQuestion = z.infer<typeof EvaluationQuestion>;
export const EvaluationFormInput = z
  .object({
    title: z.string().trim().min(1).max(200),
    questions: z.array(EvaluationQuestion).min(1).max(20),
  })
  .refine((v) => new Set(v.questions.map((q) => q.id)).size === v.questions.length, {
    message: "question IDs must be unique",
  });
export type EvaluationFormInput = z.infer<typeof EvaluationFormInput>;
export const ReviseEvaluationForm = z.object({
  expectedVersion: z.number().int().positive(),
  form: EvaluationFormInput,
});
export const EvaluationCampaignInput = z
  .object({
    formVersionId: z.uuid(),
    courseId: z.uuid().nullable().default(null),
    sessionId: z.uuid().nullable().default(null),
    minResponses: z.number().int().min(5).max(100).default(5),
  })
  .refine((v) => Boolean(v.courseId) !== Boolean(v.sessionId), { message: "choose a course or session" });
export type EvaluationCampaignInput = z.input<typeof EvaluationCampaignInput>;
export const SubmitEvaluation = z.object({
  answers: z.record(z.string().max(64), z.union([z.number().int().min(1).max(5), z.string().trim().max(2000)])),
});
export type SubmitEvaluation = z.infer<typeof SubmitEvaluation>;

export interface EvaluationFormView extends EvaluationFormInput {
  id: string;
  versionId: string;
  version: number;
  canEdit: boolean;
}
export interface EvaluationCampaignView {
  id: string;
  formVersionId: string;
  title: string;
  version: number;
  targetTitle: string;
  courseId: string | null;
  sessionId: string | null;
  minResponses: number;
  openedAt: string;
  closedAt: string | null;
}
export interface EvaluationInvitation {
  id: string;
  campaign: EvaluationCampaignView;
  questions: EvaluationQuestion[];
}
export interface EvaluationOptions {
  forms: EvaluationFormView[];
  courses: { id: string; title: string }[];
  sessions: { id: string; title: string }[];
}
export interface EvaluationResult {
  campaign: EvaluationCampaignView;
  state: "open" | "insufficient" | "ready";
  /** Null until the round is closed and the threshold is reached. */
  responseCount: number | null;
  questions: {
    id: string;
    label: string;
    kind: "scale" | "text";
    count: number | null;
    average: number | null;
    texts: string[];
    truncated: boolean;
  }[];
}
