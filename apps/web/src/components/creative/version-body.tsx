/** Displays a saved creative version using the document viewer supplied by its caller. */
"use client";
import type { ComponentProps, ComponentType } from "react";
import type { CreativeArtifactKind, CreativeBoardScene } from "@academy/contracts";
import { CanvasVersion } from "./canvas-review";
import type { ToolPlace } from "./canvas-files";
import { MermaidVersion } from "./mermaid";
/** place: where a saved canvas's tiles fetch their files (the version's own); marking: feedback marks on it (ADR 0111). */
export function CreativeVersionBody({
  Document,
  kind,
  content,
  title,
  place,
  marking,
}: {
  Document: ComponentType<{ token: null; spaceId: string; doc: unknown }>;
  kind: CreativeArtifactKind;
  content: Record<string, unknown>;
  title: string;
  place?: ToolPlace;
  marking?: Omit<ComponentProps<typeof CanvasVersion>, "scene" | "title" | "place">;
}) {
  if (kind === "whiteboard")
    return <CanvasVersion scene={content as unknown as CreativeBoardScene} title={title} place={place} {...marking} />;
  if (kind === "mermaid") return <MermaidVersion content={content} title={title} />;
  // Embeds in a saved document show only their kind: they open from the document itself.
  if (kind === "canvas") return <Document token={null} spaceId="" doc={content.doc} />;
  return (
    <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words text-sm">
      {typeof content.text === "string"
        ? content.text
        : typeof content.url === "string"
          ? content.url
          : JSON.stringify(content, null, 2)}
    </pre>
  );
}
