import { z } from "zod";
export const CreateCreativePerception = z.object({
  title: z.string().trim().min(1).max(200),
  questions: z
    .array(z.object({ prompt: z.string().trim().min(1).max(500), kind: z.enum(["text", "scale"]) }))
    .min(1)
    .max(10),
  intent: z.string().trim().min(1).max(5000),
});
export const CreativePerceptionAnswer = z.object({
  questionId: z.uuid(),
  value: z.union([z.string().trim().min(1).max(5000), z.number().int().min(1).max(5)]),
});
export const AnswerCreativePerception = z.object({ answers: z.array(CreativePerceptionAnswer).min(1).max(10) });
export interface CreativePerceptionQuestion {
  id: string;
  prompt: string;
  kind: "text" | "scale";
}
export interface CreativePerceptionSummary {
  id: string;
  versionId: string;
  title: string;
  ownerName: string | null;
  mine: boolean;
  closed: boolean;
  revision: number;
  canRespond: boolean;
  createdAt: string;
}
export interface CreativePerceptionResponse {
  id: string;
  authorName: string | null;
  mine: boolean;
  answers: z.infer<typeof CreativePerceptionAnswer>[];
  createdAt: string;
}
export interface CreativePerceptionDetail {
  test: CreativePerceptionSummary;
  questions: CreativePerceptionQuestion[];
  intent: string | null;
  responses: CreativePerceptionResponse[];
}
