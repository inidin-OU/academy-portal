"use client";
import { AiUploadCheck } from "@/components/ai-upload";
import { PICTURE_TYPES } from "./canvas-files";
import { DRAFT_DRAG } from "./canvas-drafts";
import { useBoard } from "./canvas-board/use-board";
import type { BoardProps } from "./canvas-board/props";
import { BoardDock, BoardMenus, BoardNotices, BoardPalette } from "./canvas-board/parts";
import { Canvas, DRAG } from "./canvas-board/helpers";

/**
 * The canvas prototype (ADR 0093): one endless board as the place of work, with a palette of tools
 * that land where they are dropped or where the right click was, and sheets to fill and pin up.
 * Pictures and files become protected files of the board, shown on tiles (ADR 0099), so they
 * stack with all other tiles; dropped or pasted files land as tiles too. Selected parts can be
 * copied onto another canvas of the room (`targets`, ADR 0103). On one's own canvas (`own`), chosen
 * parts are handed in for a task and the whole canvas is kept as an interim state; drafts made
 * before the canvas are brought onto it (ADR 0111).
 */
export function CreativeCanvasBoard(props: BoardProps) {
  const b = useBoard(props);
  const {
    state,
    epoch,
    setApi,
    uploading,
    aiFiles,
    setAiFiles,
    provider,
    picture,
    pictureAt,
    place,
    wrap,
    writable,
    t,
    placeFiles,
    pasteParts,
    drop,
    contextMenu,
  } = b;
  return (
    <div className="flex h-full min-h-[20rem] gap-2">
      <BoardPalette b={b} />
      <div
        ref={wrap}
        className="relative min-w-0 flex-1"
        onDragOverCapture={(e) => {
          if ([DRAG, DRAFT_DRAG, "Files"].some((type) => e.dataTransfer.types.includes(type))) e.preventDefault();
        }}
        onDropCapture={(e) => void drop(e)}
        onContextMenuCapture={contextMenu}
      >
        <BoardNotices b={b} />
        {state?.ready ? (
          <Canvas
            key={epoch}
            tools
            place={place}
            scene={state.scene}
            name=""
            editable={writable}
            onApi={setApi}
            onFiles={(files) => void placeFiles(files)}
            onElements={pasteParts}
            className="h-full"
            onChange={(elements, files) => provider?.change(elements, files)}
          />
        ) : (
          <p className="p-4 text-sm text-slate-500">
            {t(`creative.board.${!state || state.status === "live" ? "connecting" : state.status}`)}
          </p>
        )}
        <BoardMenus b={b} />
        <BoardDock b={b} />
        <p
          role="status"
          className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-white/80 px-3 py-0.5 text-xs text-slate-500 dark:bg-slate-900/80"
        >
          {uploading > 0
            ? t("creative.canvasPreview.uploading")
            : t(
                `creative.board.${!state ? "connecting" : state.status === "live" ? (state.pending ? "saving" : "saved") : state.status}`,
              )}
        </p>
        {writable && (
          <div className="absolute bottom-2 left-2 z-30 rounded-lg bg-white/90 px-2 py-1 shadow-sm dark:bg-slate-900/90">
            <AiUploadCheck checked={aiFiles} onChange={setAiFiles} label={t("common.aiUpload.files")} />
          </div>
        )}
        <input
          ref={picture}
          type="file"
          accept={PICTURE_TYPES.join(",")}
          multiple
          hidden
          onChange={(e) => {
            void placeFiles([...(e.target.files ?? [])], pictureAt.current ?? undefined);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
