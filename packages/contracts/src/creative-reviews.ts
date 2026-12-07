import { z } from "zod";
import type { CreativeAsset, CreativeVersion } from "./creative-artifacts";

export const CreativeVersionGrant = z.object({
  memberId: z.uuid(),
  comment: z.boolean().default(false),
  derive: z.boolean().default(false),
  expiresAt: z.iso.datetime().nullable().default(null),
});
export const ShareCreativeVersion = z
  .object({
    revision: z.number().int().positive(),
    spaceRead: z.boolean().default(false),
    spaceComment: z.boolean().default(false),
    spaceDerive: z.boolean().default(false),
    members: z.array(CreativeVersionGrant).max(200).default([]),
  })
  .refine((v) => v.spaceRead || (!v.spaceComment && !v.spaceDerive), "room permissions require read access");
export type ShareCreativeVersion = z.infer<typeof ShareCreativeVersion>;
export interface CreativeVersionSharing extends ShareCreativeVersion {}
/** A region of a picture or PDF page of the version, in parts of its width and height. */
export const CreativeAssetAnchor = z
  .object({
    assetId: z.uuid(),
    page: z.number().int().min(1).max(10000).default(1),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().positive().max(1),
    height: z.number().positive().max(1),
  })
  .refine((a) => a.x + a.width <= 1.000001 && a.y + a.height <= 1.000001, "region exceeds page");
/** A region of a saved canvas (ADR 0111), in the canvas's own coordinates. */
export const CreativeSceneAnchor = z
  .object({
    kind: z.literal("scene"),
    x: z.number().min(-10_000_000).max(10_000_000),
    y: z.number().min(-10_000_000).max(10_000_000),
    width: z.number().positive().max(1_000_000),
    height: z.number().positive().max(1_000_000),
  })
  .strict();
export const CreativeFeedbackAnchor = z.union([CreativeSceneAnchor, CreativeAssetAnchor]);
export type CreativeFeedbackAnchor = z.infer<typeof CreativeFeedbackAnchor>;
export const isSceneAnchor = (a: CreativeFeedbackAnchor | null | undefined): a is z.infer<typeof CreativeSceneAnchor> =>
  !!a && "kind" in a && a.kind === "scene";
export const CreateCreativeFeedback = z.object({
  body: z.string().trim().min(1).max(5000),
  anchor: CreativeFeedbackAnchor.nullable().default(null),
});
export interface CreativeFeedback {
  id: string;
  versionId: string;
  authorName: string | null;
  mine: boolean;
  body: string;
  anchor: z.infer<typeof CreativeFeedbackAnchor> | null;
  resolved: boolean;
  revision: number;
  canResolve: boolean;
  createdAt: string;
}
export interface CreativeReviewSummary extends CreativeVersion {
  mine: boolean;
  canComment: boolean;
  canDerive: boolean;
}
export interface CreativeReview {
  version: CreativeReviewSummary;
  content: Record<string, unknown>;
  manifest: Omit<CreativeAsset, "artifactId" | "createdAt">[];
  feedback: CreativeFeedback[];
  sharing: CreativeVersionSharing | null;
}
