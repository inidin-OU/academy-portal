"use client";

import { useEffect, type DragEvent, type MouseEvent as ReactMouseEvent, useRef } from "react";
import { CREATIVE_TOOL_URL, creativeToolOf, type CreativeTool } from "@academy/contracts";
import { TILE_LOOK } from "../canvas-tools";
import { uploadProblem } from "../canvas-files";
import { selectionOf } from "../canvas-copy";
import { DRAFT_DRAG } from "../canvas-drafts";
import { saveCanvasVersion } from "../canvas-submit";
import { DRAG, base, type Item } from "./helpers";
import type { Part1 } from "./use-board-1";
import type { Part2 } from "./use-board-2";
import type { Part3 } from "./use-board-3";

/** The board's hooks and actions, part 4 of 5. */
export function useBoardPart4(c: Part1 & Part2 & Part3) {
  const {
    token,
    spaceId,
    artifactId,
    setSheetsOpen,
    api,
    setSubmitting,
    setAssisting,
    provider,
    menu,
    setMenu,
    setFileProblem,
    setNotice,
    setKeeping,
    setStatesOpen,
    setKeptCount,
    setNaming,
    wrap,
    ready,
    writable,
    toScene,
    add,
    t,
    placeFiles,
    placeDraft,
  } = c;
  // Whether this opening already brought the older tiles up to date (once per opening).
  const upgraded = useRef(false);

  /** The whole canvas as it is now, kept as an interim state (a fixed version) under a name of one's own (ADR 0115). */
  const keep = async (label: string) => {
    setKeeping(true);
    try {
      const v = await saveCanvasVersion(
        token,
        spaceId,
        artifactId,
        ready,
        label.trim() ? { label: label.trim() } : undefined,
      );
      setNaming(null);
      setNotice(t("creative.canvasPreview.kept", { n: v.label ?? t("creative.canvasPreview.state", { n: v.number }) }));
      setKeptCount((n) => n + 1);
    } catch (e) {
      setFileProblem(uploadProblem(e, "", t));
    } finally {
      setKeeping(false);
    }
  };
  const startSubmit = () => {
    if (!api) return;
    const parts = selectionOf(api),
      sheets = parts
        .filter((e) => e.type === "frame")
        .map((e) => (e as { name?: string | null }).name)
        .filter(Boolean);
    setSubmitting({
      elementIds: parts.map((e) => e.id),
      title: sheets.join(", ").slice(0, 200) || t("creative.canvasPreview.selection"),
    });
  };

  const drop = async (e: DragEvent) => {
    if (!wrap.current?.contains(e.target as Node)) return;
    const item = e.dataTransfer.getData(DRAG) as Item,
      draft = e.dataTransfer.getData(DRAFT_DRAG);
    const files = [...e.dataTransfer.files];
    if (!item && !draft && !files.length) return;
    e.preventDefault();
    e.stopPropagation();
    if (draft) void placeDraft(draft, toScene(e.clientX, e.clientY));
    else if (item) void add(item, toScene(e.clientX, e.clientY));
    else void placeFiles(files, toScene(e.clientX, e.clientY));
  };
  // Once per opening, by someone who may draw: older pictures and notes become tiles, and every
  // tile loses its frame (ADR 0101). New ids follow from the old ones, so two people doing this
  // at the same moment make the same tiles.
  useEffect(() => {
    if (!api || !writable || !provider || upgraded.current) return;
    upgraded.current = true;
    void (async () => {
      const { convertToExcalidrawElements, newElementWith, CaptureUpdateAction } =
        await import("@excalidraw/excalidraw");
      const all = api.getSceneElementsIncludingDeleted(),
        byId = new Map(all.map((e) => [e.id, e]));
      const isNote = (e: (typeof all)[number]) =>
        e.type === "rectangle" && e.backgroundColor === "#ffec99" && e.strokeColor === "#f08c00";
      const noteTexts = new Set(
        all
          .filter((e) => !e.isDeleted && isNote(e))
          .flatMap((e) => (e.boundElements ?? []).filter((b) => b.type === "text").map((b) => b.id)),
      );
      const tile = (e: (typeof all)[number], tool: CreativeTool, customData: Record<string, unknown>) =>
        convertToExcalidrawElements(
          [
            {
              ...base(e.x, e.y, e.width, e.height),
              ...TILE_LOOK,
              id: e.id + "-tile",
              angle: e.angle,
              frameId: e.frameId,
              groupIds: e.groupIds,
              type: "embeddable",
              link: CREATIVE_TOOL_URL + tool,
              customData,
            } as never,
          ],
          { regenerateIds: false },
        );
      let changed = false;
      const out = all.flatMap((e) => {
        if (e.isDeleted || byId.has(e.id + "-tile")) return [e];
        if (noteTexts.has(e.id)) {
          changed = true;
          return [newElementWith(e, { isDeleted: true })];
        }
        if (e.type === "embeddable" && creativeToolOf(e.link) && (e.strokeColor !== "transparent" || !e.roundness)) {
          changed = true;
          return [newElementWith(e, TILE_LOOK)];
        }
        const asset = e.type === "image" && typeof e.fileId === "string" ? provider.assetOf(e.fileId) : null;
        if (asset) {
          changed = true;
          return [
            newElementWith(e, { isDeleted: true }),
            ...tile(e, "picture", { assetId: asset, name: "", mime: "" }),
          ];
        }
        if (isNote(e)) {
          const label = (e.boundElements ?? []).map((b) => byId.get(b.id)).find((x) => x?.type === "text") as
            { originalText?: string; text?: string } | undefined;
          changed = true;
          return [
            newElementWith(e, { isDeleted: true }),
            ...tile(e, "note", { text: label?.originalText ?? label?.text ?? "", color: "#ffec99" }),
          ];
        }
        return [e];
      });
      if (changed) api.updateScene({ elements: out, captureUpdate: CaptureUpdateAction.NEVER });
    })();
  }, [api, writable, provider]);

  /** Right click on empty canvas opens the tools here; on an element, Excalidraw's own menu stays. */
  const contextMenu = (e: ReactMouseEvent) => {
    // Right clicks in a window opened from a tile (the diagram editor) are not the canvas's.
    if (!api || !writable || !wrap.current?.contains(e.target as Node)) return;
    const point = toScene(e.clientX, e.clientY);
    const hit = api
      .getSceneElements()
      .some(
        (el) =>
          point.x >= el.x &&
          point.x <= el.x + el.width &&
          point.y >= el.y &&
          point.y <= el.y + el.height &&
          el.type !== "frame",
      );
    if (hit) return;
    e.preventDefault();
    e.stopPropagation();
    const r = wrap.current!.getBoundingClientRect();
    setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, scene: point });
  };
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu, setMenu]);

  const toggleStates = () => {
    setStatesOpen((v) => !v);
    setSheetsOpen(false);
    setNaming(null);
    setAssisting(false);
  };
  return { keep, startSubmit, drop, contextMenu, toggleStates };
}

export type Part4 = ReturnType<typeof useBoardPart4>;
