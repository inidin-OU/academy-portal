"use client";

import { useCallback } from "react";
import { CREATIVE_TOOL_URL } from "@academy/contracts";
import { TILE_LOOK } from "../canvas-tools";
import { fileTileSize, MAX_FILE_BYTES, PICTURE_TYPES, uploadBoardFile, uploadProblem } from "../canvas-files";
import { assetsOf, copiesOf, middleOf, selectionOf, topOf } from "../canvas-copy";
import { api as client } from "@/lib/api";
import { base } from "./helpers";
import type { Part1 } from "./use-board-1";

/** The board's hooks and actions, part 2 of 5. */
export function useBoardPart2(c: Part1) {
  const {
    token,
    spaceId,
    artifactId,
    api,
    setUploading,
    aiFiles,
    setFileProblem,
    setCopyOpen,
    setNotice,
    place,
    writable,
    center,
    t,
  } = c;

  /** Files from the desktop, the clipboard or the picker: kept with the board first, then placed as tiles. */
  const placeFiles = useCallback(
    async (files: File[], at?: { x: number; y: number }) => {
      if (!api || !writable) return;
      const p = at ?? center();
      const { convertToExcalidrawElements, CaptureUpdateAction } = await import("@excalidraw/excalidraw");
      for (const [i, file] of files.slice(0, 10).entries()) {
        if (file.size > MAX_FILE_BYTES) {
          setFileProblem(t("creative.canvasPreview.tooLarge", { name: file.name }));
          continue;
        }
        setUploading((n) => n + 1);
        try {
          const kept = await uploadBoardFile(place, file, aiFiles);
          let [w, h] = fileTileSize(file.name);
          const isPicture = PICTURE_TYPES.includes(file.type);
          if (isPicture) {
            const bitmap = await createImageBitmap(file).catch(() => null);
            if (bitmap) {
              const scale = Math.min(1, 600 / Math.max(bitmap.width, bitmap.height));
              w = Math.max(80, Math.round(bitmap.width * scale));
              h = Math.max(80, Math.round(bitmap.height * scale));
              bitmap.close();
            }
          }
          const made = convertToExcalidrawElements([
            {
              ...base(p.x - w / 2 + i * 40, p.y - h / 2 + i * 40, w, h),
              ...TILE_LOOK,
              type: "embeddable",
              link: CREATIVE_TOOL_URL + (isPicture ? "picture" : "file"),
              customData: { ...kept },
            } as never,
          ]);
          api.updateScene({
            elements: [...api.getSceneElementsIncludingDeleted(), ...made],
            captureUpdate: CaptureUpdateAction.IMMEDIATELY,
          });
        } catch (e) {
          setFileProblem(uploadProblem(e, file.name, t));
        } finally {
          setUploading((n) => n - 1);
        }
      }
    },
    [api, writable, center, place, t, aiFiles, setFileProblem, setUploading],
  );

  /** Copies the selected parts onto another canvas of the room, above what lies there, with their files. */
  const copyTo = async (target: { id: string; label: string }) => {
    if (!api) return;
    setCopyOpen(false);
    const parts = selectionOf(api),
      skipped = parts.filter((e) => e.type === "image").length;
    const take = parts.filter((e) => e.type !== "image");
    if (!take.length) return;
    setUploading((n) => n + 1);
    try {
      const assets = assetsOf(take),
        files = assets.length ? (await client.creative(token).copyAssets(spaceId, target.id, assets)).copies : {};
      const there = await client.creative(token).board(spaceId, target.id);
      await client.creative(token).updateBoard(spaceId, target.id, {
        elements: copiesOf(take, files, topOf(there.scene?.elements ?? [])),
        files: {},
      });
      setNotice(
        t("creative.canvasPreview.copied", { n: take.length, target: target.label }) +
          (skipped ? " " + t("creative.canvasPreview.picturesSkipped") : ""),
      );
    } catch (e) {
      setFileProblem(uploadProblem(e, target.label, t));
    } finally {
      setUploading((n) => n - 1);
    }
  };
  /** Parts pasted from another canvas whose tiles show files: the files are copied here first. */
  const pasteParts = useCallback(
    (parts: Record<string, unknown>[]) => {
      const take = (parts as Parameters<typeof assetsOf>[0]).filter((e) => !e.isDeleted && e.type !== "image");
      const assets = assetsOf(take);
      if (!api || !writable || !assets.length) return false;
      void (async () => {
        setUploading((n) => n + 1);
        try {
          const { CaptureUpdateAction } = await import("@excalidraw/excalidraw");
          const files = (await client.creative(token).copyAssets(spaceId, artifactId, assets)).copies;
          const at = center(),
            mid = middleOf(take);
          const copies = copiesOf(take, files, topOf(api.getSceneElements()), { x: at.x - mid.x, y: at.y - mid.y });
          api.updateScene({
            elements: [...api.getSceneElementsIncludingDeleted(), ...(copies as never[])],
            appState: { selectedElementIds: Object.fromEntries(copies.map((c) => [c.id, true as const])) },
            captureUpdate: CaptureUpdateAction.IMMEDIATELY,
          });
        } catch (e) {
          setFileProblem(uploadProblem(e, "", t));
        } finally {
          setUploading((n) => n - 1);
        }
      })();
      return true;
    },
    [api, writable, token, spaceId, artifactId, center, t, setFileProblem, setUploading],
  );
  return { placeFiles, copyTo, pasteParts };
}

export type Part2 = ReturnType<typeof useBoardPart2>;
