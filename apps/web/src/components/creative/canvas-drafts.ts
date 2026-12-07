import type { CreativeTool } from "@academy/contracts";
import { api } from "@/lib/api";
import { PICTURE_TYPES } from "./canvas-files";

/**
 * Drafts made before the canvas (documents, diagrams, files, links, work logs, boards) brought
 * onto a canvas (ADR 0111): each becomes the tiles it would be made of today. The draft stays as
 * it was; files are copied onto the canvas.
 */
export const DRAFT_DRAG = "application/x-academy-draft";
const TO_CANVAS = "academy:creative-to-canvas";

/** Asks the open canvas to take a draft (from the drafts beside it). */
export const sendToCanvas = (artifactId: string) =>
  window.dispatchEvent(new CustomEvent(TO_CANVAS, { detail: { artifactId } }));
export function onSendToCanvas(take: (artifactId: string) => void) {
  const listen = (e: Event) => {
    const id = (e as CustomEvent<{ artifactId?: unknown }>).detail?.artifactId;
    if (typeof id === "string") take(id);
  };
  window.addEventListener(TO_CANVAS, listen);
  return () => window.removeEventListener(TO_CANVAS, listen);
}

type Element = Record<string, unknown> & {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  type: string;
  isDeleted?: boolean;
  index?: string | null;
};
export interface DraftParts {
  /** Tiles to make; a file a tile shows is named by the draft's asset id, to be copied first. */
  tiles: { tool: CreativeTool; data: Record<string, unknown> }[];
  /** A board's own drawing, to copy as it is. */
  elements: Element[];
  /** Files of the draft to copy onto the canvas. */
  assets: string[];
  /** Pictures of an old board kept inside its drawing, which a canvas does not take. */
  skipped: number;
}

/** The plain text of a document with a canvas (its blocks one per line). */
function textOf(node: unknown, depth = 0): string {
  if (!node || typeof node !== "object" || depth > 50) return "";
  const n = node as { type?: string; text?: unknown; content?: unknown[] };
  if (typeof n.text === "string") return n.text;
  const inner = Array.isArray(n.content) ? n.content.map((c) => textOf(c, depth + 1)) : [];
  return ["paragraph", "heading", "listItem", "codeBlock", "blockquote"].includes(n.type ?? "")
    ? inner.join("") + "\n"
    : inner.join("");
}

/** `when` formats a protocol entry's moment for its text tile, in the viewer's zone (ADR 0535 addendum Z6). */
export async function partsOfDraft(
  token: string,
  spaceId: string,
  draftId: string,
  when: (iso: string) => string,
): Promise<DraftParts> {
  const client = api.creative(token);
  const { artifact, content, assets } = await client.artifact(spaceId, draftId);
  const out: DraftParts = { tiles: [], elements: [], assets: [], skipped: 0 };
  const file = (f: (typeof assets)[number]) => {
    out.assets.push(f.id);
    out.tiles.push({
      tool: PICTURE_TYPES.includes(f.mime) ? "picture" : "file",
      data: { assetId: f.id, name: f.filename, mime: f.mime, bytes: f.bytes },
    });
  };
  const text = (value: string) => {
    if (value.trim()) out.tiles.push({ tool: "text", data: { text: value.trim().slice(0, 20000) } });
  };
  switch (artifact.kind) {
    case "mermaid":
      out.tiles.push({ tool: "mermaid", data: { source: typeof content.source === "string" ? content.source : "" } });
      break;
    case "document":
      text(typeof content.text === "string" ? content.text : "");
      break;
    case "link":
      if (typeof content.url === "string")
        out.tiles.push({ tool: "note", data: { text: artifact.title + "\n" + content.url, color: "#d0ebff" } });
      break;
    case "file":
      assets.forEach(file);
      break;
    case "canvas":
      text(textOf(content.doc));
      break;
    case "protocol": {
      const entries = Array.isArray(content.entries)
        ? (content.entries as { at?: string; text?: string; assetIds?: string[] }[])
        : [];
      text(entries.map((e) => `${e.at ? when(e.at) + "\n" : ""}${e.text ?? ""}`).join("\n\n"));
      const photos = new Set(entries.flatMap((e) => e.assetIds ?? []));
      assets.filter((f) => photos.has(f.id)).forEach(file);
      break;
    }
    case "whiteboard": {
      const scene = (await client.board(spaceId, draftId)).scene;
      const live = ((scene?.elements ?? []) as unknown as Element[]).filter((e) => !e.isDeleted);
      out.skipped = live.filter((e) => e.type === "image").length;
      out.elements = live.filter((e) => e.type !== "image");
      out.assets.push(
        ...new Set(
          out.elements
            .map((e) => (e.customData as { assetId?: unknown } | undefined)?.assetId)
            .filter((a): a is string => typeof a === "string"),
        ),
      );
      break;
    }
  }
  return out;
}

/** Whether a draft has anything yet that would become tiles on the canvas. */
export function draftEmpty(kind: string, content: Record<string, unknown>, assets: unknown[]): boolean {
  switch (kind) {
    case "mermaid":
      return !(typeof content.source === "string" && content.source.trim());
    case "document":
      return !(typeof content.text === "string" && content.text.trim());
    case "link":
      return typeof content.url !== "string";
    case "file":
      return !assets.length;
    case "canvas":
      return !textOf(content.doc).trim();
    case "protocol":
      return !(
        Array.isArray(content.entries) &&
        (content.entries as { text?: string; assetIds?: string[] }[]).some((e) => e.text?.trim() || e.assetIds?.length)
      );
    case "whiteboard":
      return !(
        Array.isArray(content.elements) && (content.elements as { isDeleted?: boolean }[]).some((e) => !e.isDeleted)
      );
    default:
      return true;
  }
}
