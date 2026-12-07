import { z } from "zod";
import { CreativeWorkMode } from "./creative";
export const CreativeProjectInput = z.object({
  title: z.string().trim().min(1).max(200),
  briefing: z.string().trim().max(20000).default(""),
  dueAt: z.iso.datetime().nullable().default(null),
  /** Defaults to the room's way of working. */
  workMode: CreativeWorkMode.optional(),
  /** A kit version of the organisation: the material everyone works with. */
  kitVersionId: z.uuid().nullable().default(null),
});
/** Left out, the kit stays; null removes it. */
export const UpdateCreativeProject = CreativeProjectInput.extend({
  revision: z.number().int().positive(),
  archived: z.boolean(),
  galleryOpen: z.boolean().optional(),
  kitVersionId: z.uuid().nullable().optional(),
});
export const CreativeTaskInput = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(10000).default(""),
  dueAt: z.iso.datetime().nullable().default(null),
  reviewerId: z.uuid(),
});
export const UpdateCreativeTask = CreativeTaskInput.extend({
  revision: z.number().int().positive(),
  closed: z.boolean(),
});
export const SubmitCreativeTask = z.object({
  requestId: z.uuid(),
  versionId: z.uuid(),
  reviewerId: z.uuid(),
  reflection: z.string().trim().max(10000).default(""),
  shareWithReviewer: z.literal(true),
});
export const ReviewCreativeSubmission = z.object({
  revision: z.number().int().positive(),
  decision: z.enum(["accepted", "revise"]),
  feedback: z.string().trim().min(1).max(10000),
});
export interface CreativeProject {
  id: string;
  spaceId: string;
  title: string;
  briefing: string;
  dueAt: string | null;
  archived: boolean;
  revision: number;
  createdAt: string;
  workMode: CreativeWorkMode;
  galleryOpen: boolean;
  kitVersionId: string | null;
}
export interface CreativeTask {
  id: string;
  projectId: string;
  title: string;
  description: string;
  dueAt: string | null;
  closed: boolean;
  revision: number;
  reviewerId: string | null;
  reviewerName: string | null;
  reviewerAvailable: boolean;
  createdAt: string;
}
export interface CreativeSubmission {
  id: string;
  taskId: string;
  versionId: string | null;
  authorId: string;
  authorName: string | null;
  reviewerId: string | null;
  reviewerName: string | null;
  reflection: string;
  status: "submitted" | "accepted" | "revise" | "withdrawn";
  feedback: string;
  revision: number;
  submittedAt: string;
  dueAtSubmission: string | null;
  late: boolean;
  versionTitle: string | null;
  versionNumber: number | null;
  mine: boolean;
  canReview: boolean;
  versionAccessible: boolean;
}
export interface CreativeProjectDetail {
  project: CreativeProject;
  tasks: CreativeTask[];
  submissions: CreativeSubmission[];
}
