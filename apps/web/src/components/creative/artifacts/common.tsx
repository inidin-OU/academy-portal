"use client";

/** What CreativeArtifacts and its parts share. */
import type { CreativeArtifactKind } from "@academy/contracts";
import { api } from "@/lib/api";

export type VersionDetail = Awaited<ReturnType<ReturnType<typeof api.creative>["version"]>>;
export const ALL_KINDS: CreativeArtifactKind[] = [
  "canvas",
  "document",
  "whiteboard",
  "mermaid",
  "file",
  "link",
  "protocol",
];
