"use client";

import { useCallback, useEffect, useState } from "react";
import { DiagramDoc } from "@academy/contracts";
import { starterDoc, TEMPLATE_TYPE } from "@/components/diagram/look";
import { CREATIVE_TOOL_URL } from "@academy/contracts";
import { TILE_LOOK, TOOL_SIZE } from "../canvas-tools";
import { fileTileSize, uploadProblem } from "../canvas-files";
import { copiesOf, middleOf, topOf } from "../canvas-copy";
import { onSendToCanvas, partsOfDraft } from "../canvas-drafts";
import { planElements, templateElements } from "../canvas-template-build";
import type { CanvasAssistantAccess, CanvasAssistantAnswer } from "@academy/contracts";
import { TEMPLATES, type Template } from "../canvas-templates";
import { api as client } from "@/lib/api";
import { base } from "./helpers";
import type { Part1 } from "./use-board-1";
import type { Part2 } from "./use-board-2";

/** The board's hooks and actions, part 3 of 5. */
export function useBoardPart3(c: Part1 & Part2) {
  const {
    token,
    spaceId,
    artifactId,
    api,
    setUploading,
    setFileProblem,
    setNotice,
    writable,
    center,
    t,
    locale,
    dateTime,
  } = c;

  /** A draft from before the canvas, as the tiles it would be made of now; its files are copied here. */
  const placeDraft = useCallback(
    async (draftId: string, at?: { x: number; y: number }) => {
      if (!api || !writable) return;
      const p = at ?? center();
      setUploading((n) => n + 1);
      try {
        const parts = await partsOfDraft(token, spaceId, draftId, dateTime);
        const copies = parts.assets.length
          ? (await client.creative(token).copyAssets(spaceId, artifactId, parts.assets)).copies
          : {};
        const { convertToExcalidrawElements, CaptureUpdateAction } = await import("@excalidraw/excalidraw");
        let x = p.x;
        const tiles = parts.tiles.flatMap(({ tool, data }) => {
          const [w, h] =
            tool === "file" || tool === "picture"
              ? fileTileSize(typeof data.name === "string" ? data.name : "")
              : TOOL_SIZE[tool];
          const asset = typeof data.assetId === "string" ? copies[data.assetId] : undefined;
          const made = convertToExcalidrawElements([
            {
              ...base(x, p.y - h / 2, w, h),
              ...TILE_LOOK,
              type: "embeddable",
              link: CREATIVE_TOOL_URL + tool,
              customData: asset ? { ...data, assetId: asset } : data,
            } as never,
          ]);
          x += w + 40;
          return made;
        });
        const mid = parts.elements.length ? middleOf(parts.elements) : p;
        const drawn = copiesOf(parts.elements, copies, topOf(api.getSceneElements()), {
          x: p.x - mid.x,
          y: p.y - mid.y,
        }) as never[];
        const made = [...tiles, ...drawn] as { id: string }[];
        if (!made.length) {
          setNotice(t("creative.canvasPreview.draftEmpty"));
          return;
        }
        api.updateScene({
          elements: [...api.getSceneElementsIncludingDeleted(), ...(made as never[])],
          appState: { selectedElementIds: Object.fromEntries(made.map((e) => [e.id, true as const])) },
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        });
        if (parts.skipped) setNotice(t("creative.canvasPreview.picturesSkipped"));
      } catch (e) {
        setFileProblem(uploadProblem(e, "", t));
      } finally {
        setUploading((n) => n - 1);
      }
    },
    [api, writable, center, token, spaceId, artifactId, t, dateTime, setFileProblem, setNotice, setUploading],
  );
  useEffect(() => onSendToCanvas((id) => void placeDraft(id)), [placeDraft]);

  /** A template's sheets and tiles around `at` (ADR 0117), then the view fits them. */
  const placeTemplate = useCallback(
    async (tpl: Template, at: { x: number; y: number }) => {
      if (!api || !writable) return;
      const { convertToExcalidrawElements, CaptureUpdateAction } = await import("@excalidraw/excalidraw");
      const diagram = {
        type: TEMPLATE_TYPE.concept,
        title: t("diagrams.types.concept"),
        doc: DiagramDoc.parse(starterDoc("concept", t, locale)),
      };
      const { skeletons } = templateElements(tpl, locale, at, diagram);
      const made = convertToExcalidrawElements(
        skeletons.map((e) => (e.type === "frame" ? { ...e, children: [] } : e)) as never,
        { regenerateIds: false },
      );
      api.updateScene({
        elements: [...api.getSceneElementsIncludingDeleted(), ...made],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      api.scrollToContent(made, { fitToViewport: true, viewportZoomFactor: 0.9, animate: true });
    },
    [api, writable, t, locale],
  );

  /** The assistant's answer (ADR 0120) as canvas elements: a filled template or its own sheets, for the preview and for placing. */
  const buildAnswer = useCallback(
    async ({ plan, sources }: CanvasAssistantAnswer, instruction: string) => {
      const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw");
      const tpl = plan.template ? TEMPLATES.find((x) => x.id === plan.template) : undefined;
      let skeletons: Record<string, unknown>[];
      if (tpl) {
        const diagram = {
          type: TEMPLATE_TYPE.concept,
          title: t("diagrams.types.concept"),
          doc: DiagramDoc.parse(starterDoc("concept", t, locale)),
        };
        skeletons = templateElements(tpl, locale, { x: 0, y: 0 }, diagram, plan.fill ?? []).skeletons;
      } else skeletons = planElements(plan, sources, { x: 0, y: 0 }, instruction, t("creative.canvasPreview.source"));
      return convertToExcalidrawElements(
        skeletons.map((e) => (e.type === "frame" ? { ...e, children: [] } : e)) as never,
        { regenerateIds: false },
      );
    },
    [t, locale],
  );
  /** Accepted from the preview (ADR 0122): to the right of what lies on the canvas, in one step that Ctrl+Z takes back. */
  const placeBuilt = useCallback(
    async (made: readonly { x: number; y: number }[]) => {
      if (!api || !writable || made.length <= 1) return;
      const { CaptureUpdateAction } = await import("@excalidraw/excalidraw");
      const now = api.getSceneElements(),
        right = now.length ? Math.max(...now.map((e) => e.x + e.width)) + 200 : 0,
        top = now.length ? Math.min(...now.map((e) => e.y)) : 0;
      const left = Math.min(...made.map((e) => e.x)),
        high = Math.min(...made.map((e) => e.y));
      const placed = made.map((e) => ({ ...e, x: e.x - left + right, y: e.y - high + top }));
      api.updateScene({
        elements: [...api.getSceneElementsIncludingDeleted(), ...(placed as never[])],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      api.scrollToContent(placed as never, { fitToViewport: true, viewportZoomFactor: 0.9, animate: true });
    },
    [api, writable],
  );
  // Whether the assistant is there for this person in this room (ADR 0122); greyed out otherwise.
  const [assistantAccess, setAssistantAccess] = useState<CanvasAssistantAccess | null>(null);
  useEffect(() => {
    let live = true;
    void client
      .creative(token)
      .assistantAccess(spaceId)
      .then(
        (a) => {
          if (live) setAssistantAccess(a);
        },
        () => {},
      );
    return () => {
      live = false;
    };
  }, [token, spaceId]);
  const assistantOff =
    assistantAccess && !assistantAccess.available
      ? t(`creative.canvasPreview.assistantOff.${assistantAccess.reason ?? "room_off"}`)
      : null;
  return { assistantAccess, setAssistantAccess, placeDraft, placeTemplate, buildAnswer, placeBuilt, assistantOff };
}

export type Part3 = ReturnType<typeof useBoardPart3>;
