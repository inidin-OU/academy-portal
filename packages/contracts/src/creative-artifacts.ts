import { z } from "zod";

export const CreativeArtifactKind = z.enum(["document", "file", "link", "whiteboard", "mermaid", "protocol", "canvas"]);
export type CreativeArtifactKind = z.infer<typeof CreativeArtifactKind>;
export const CreativeShareRole = z.enum(["viewer", "editor"]);
export type CreativeShareRole = z.infer<typeof CreativeShareRole>;
export const CreateCreativeArtifact = z.object({
  title: z.string().trim().min(1).max(200),
  kind: CreativeArtifactKind,
  /** Work in a project: its way of working decides who sees it, for good. */
  projectId: z.uuid().nullable().default(null),
});
export const UpdateCreativeArtifact = z.object({
  revision: z.number().int().positive(),
  title: z.string().trim().min(1).max(200).optional(),
  content: z.record(z.string(), z.unknown()).optional(),
  archived: z.boolean().optional(),
});
export const ShareCreativeArtifact = z.object({
  revision: z.number().int().positive(),
  visibility: z.enum(["private", "space"]),
  spaceRole: CreativeShareRole.default("viewer"),
  members: z
    .array(z.object({ memberId: z.uuid(), role: CreativeShareRole }))
    .max(200)
    .default([]),
});
export interface CreativeArtifact {
  id: string;
  spaceId: string;
  title: string;
  kind: CreativeArtifactKind;
  ownerId: string | null;
  ownerName: string | null;
  mine: boolean;
  editable: boolean;
  visibility: "private" | "space";
  spaceRole: CreativeShareRole;
  archived: boolean;
  revision: number;
  sourceVersionId: string | null;
  projectId: string | null;
  /** A canvas of the room (ADR 0097): a person's own, a group's, or the class's. */
  canvasRole: "person" | "group" | "class" | null;
  canvasGroupId: string | null;
  /** The trainer's board this canvas belongs to (ADR 0103). */
  boardId: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface CreativeAsset {
  id: string;
  artifactId: string;
  filename: string;
  mime: string;
  bytes: number;
  sha256: string;
  createdAt: string;
  /** Made by a model: its uploader said so, or its Content Credentials do (ADR 0317). Absent: not known to be. */
  aiGenerated?: boolean;
}
export interface CreativeArtifactDetail {
  artifact: CreativeArtifact;
  content: Record<string, unknown>;
  assets: CreativeAsset[];
  shares: { memberId: string; role: CreativeShareRole }[];
}
/**
 * Saving a fixed version. On a canvas, `elementIds` keeps only these parts (with what lies on a
 * chosen sheet and the labels of chosen shapes) and the files they show: a submission made from
 * a selection (ADR 0111).
 */
export const SaveCreativeVersion = z.object({
  revision: z.number().int().positive(),
  elementIds: z.array(z.string().min(1).max(200)).min(1).max(10000).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  /** A name of one's own for the state (ADR 0115); it can be changed later, the state cannot. */
  label: z.string().trim().max(200).optional(),
});
export const RenameCreativeVersion = z.object({ label: z.string().trim().max(200) });
export interface CreativeVersion {
  id: string;
  artifactId: string;
  number: number;
  revision: number;
  title: string;
  /** The owner's own name for this state, if any (ADR 0115). */
  label: string | null;
  kind: CreativeArtifactKind;
  sha256: string;
  createdAt: string;
}
