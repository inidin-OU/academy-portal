import type { CreativeArtifactKind, CreativeMember, CreativeProject, CreativeSpace } from "@academy/contracts";

/** What CreativeArtifacts is given. */
export interface Props {
  token: string;
  space: CreativeSpace;
  members: CreativeMember[];
  requestedReview?: { versionId: string; request: number } | null;
  kinds?: CreativeArtifactKind[];
  createKinds?: CreativeArtifactKind[];
  drafts?: boolean;
  heading?: { title: string; hint: string };
  projects?: CreativeProject[];
  open?: { id: string; request: number } | null;
  onReview?: (versionId: string) => void;
  onOpenArtifact?: (id: string, kind: CreativeArtifactKind) => void;
}
