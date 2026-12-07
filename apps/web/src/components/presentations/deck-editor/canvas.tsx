// The canvas: the deck drawn at the camera, with the text being edited, hit areas, click badges and the
// selection's handles; over it the open slide's banner and the zoom buttons.
import type { CanvasDeck, DeckItem, DeckVideo } from "@academy/contracts";
import { bounds, fit, linesOf, membersOf, resolveConnectors, worldTransform, type Camera } from "@/lib/deck";
import { useI18n } from "@/lib/i18n";
import { DeckItemView, DeckVideos, TableView } from "../deck-item";
import { AvatarLive } from "../presenter";
import { docFromPlain, RichEditorBox } from "../rich-editor";
import { AiMarks, DeckDesign } from "../slide-design";
import { Tool } from "./toolbar-parts";
import type { CanvasPointer } from "./use-canvas-pointer";
import type { DeckCamera } from "./use-deck-camera";
import type { DeckDocument } from "./use-deck-document";

type Edit = Pick<DeckDocument, "editing" | "editText" | "editCell" | "finishEditing" | "setRichEditor">;

/** The world at the camera: what is drawn, and what the pointer meets. */
function World({
  shown,
  camera,
  size,
  imageBase,
  edit,
  draft,
  sel,
  onSlide,
}: {
  shown: CanvasDeck;
  camera: Camera;
  size: { w: number; h: number };
  imageBase: string;
  edit: Edit;
  draft: { x: number; y: number; w: number; h: number } | null;
  sel: DeckItem | null;
  onSlide: Set<string> | null;
}) {
  const { editing, editText, editCell, finishEditing } = edit;
  const handle = 14 / camera.scale;
  const badge = 22 / camera.scale;
  return (
    <div className="absolute top-0 left-0 origin-top-left" style={{ transform: worldTransform(camera, size) }}>
      <DeckDesign deck={shown}>
        {shown.items.map((item) =>
          item.id === editing && item.type === "text" ? (
            <div
              key={item.id}
              data-editing
              className="absolute z-10 break-words outline-2 outline-offset-4 outline-sky-500 outline-dashed"
              style={{
                left: item.x,
                top: item.y,
                width: item.w,
                minHeight: item.h,
                fontSize: item.fontSize,
                color: item.color,
                textAlign: item.align,
                transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
              }}
            >
              <RichEditorBox
                doc={item.doc ?? docFromPlain(item.text)}
                onChange={(doc) => editText(item.id, doc)}
                onDone={finishEditing}
                onReady={edit.setRichEditor}
              />
            </div>
          ) : item.id === editing && item.type === "table" ? (
            <div
              key={item.id}
              data-editing
              className="absolute z-10 outline-2 outline-offset-4 outline-sky-500 outline-dashed"
              style={{
                left: item.x,
                top: item.y,
                width: item.w,
                height: item.h,
                transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
              }}
            >
              <TableView
                item={item}
                style={{ left: 0, top: 0, width: "100%", height: "100%" }}
                onCell={(r, c, text) => editCell(item.id, r, c, text)}
                onDone={finishEditing}
              />
            </div>
          ) : (
            <DeckItemView
              key={item.id}
              item={item}
              imageBase={imageBase}
              outline
              faded={!!onSlide && !onSlide.has(item.id)}
            />
          ),
        )}
        <AiMarks deck={shown} />
      </DeckDesign>
      {draft && (
        <div
          className="pointer-events-none absolute border-2 border-dashed border-sky-500 bg-sky-500/5"
          style={{
            left: draft.x,
            top: draft.y,
            width: draft.w,
            height: draft.h,
            borderWidth: 2 / camera.scale,
          }}
        />
      )}
      {/* Hit areas, in the same order, so the topmost item gets the pointer. */}
      {shown.items
        .filter((item) => item.id !== editing && !(item.type === "shape" && item.from))
        .map((item) => (
          <div
            key={item.id}
            data-item={item.id}
            className="absolute cursor-move"
            style={{
              left: item.x,
              top: item.y,
              width: item.w,
              height: item.h,
              borderRadius: item.type === "frame" ? Math.min(item.w, item.h) * 0.035 : undefined,
              transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
            }}
          />
        ))}
      {/* The click an item appears at, as a small numbered badge. */}
      {shown.items
        .filter((i) => (i.appear || linesOf(i)) && i.id !== editing)
        .map((i) => (
          <span
            key={`badge-${i.id}`}
            className="pointer-events-none absolute grid place-items-center rounded-full bg-violet-500 font-semibold text-white shadow"
            style={{
              left: i.x - badge / 2,
              top: i.y - badge / 2,
              width: badge,
              height: badge,
              fontSize: badge * 0.55,
            }}
            aria-hidden
          >
            {i.appear ?? linesOf(i)?.from}
          </span>
        ))}
      {sel && sel.id !== editing && (
        <div
          className="pointer-events-none absolute border-sky-500"
          style={{
            left: sel.x,
            top: sel.y,
            width: sel.w,
            height: sel.h,
            transform: sel.rotation ? `rotate(${sel.rotation}deg)` : undefined,
            borderWidth: 2 / camera.scale,
            borderRadius: sel.type === "frame" ? Math.min(sel.w, sel.h) * 0.035 : undefined,
          }}
        >
          <div
            data-handle="resize"
            className="pointer-events-auto absolute cursor-nwse-resize rounded-sm border-white bg-sky-500"
            style={{
              width: handle,
              height: handle,
              right: -handle / 2,
              bottom: -handle / 2,
              borderWidth: 2 / camera.scale,
            }}
          />
          <div
            data-handle="rotate"
            className="pointer-events-auto absolute cursor-grab rounded-full border-white bg-teal-500"
            style={{
              width: handle,
              height: handle,
              left: `calc(50% - ${handle / 2}px)`,
              top: -handle * 2.5,
              borderWidth: 2 / camera.scale,
            }}
          />
        </div>
      )}
    </div>
  );
}

export interface CanvasProps {
  deck: CanvasDeck;
  imageBase: string;
  videos: Record<string, DeckVideo>;
  cam: Pick<DeckCamera, "camera" | "setCamera" | "size" | "view" | "zoom">;
  pointer: CanvasPointer;
  edit: Edit;
  sel: DeckItem | null;
  focus: string | null;
  placing: "text" | null;
  close: () => void;
  frameTitle: (id: string) => string;
}

export function Canvas({
  deck,
  imageBase,
  videos,
  cam,
  pointer,
  edit,
  sel,
  focus,
  placing,
  close,
  frameTitle,
}: CanvasProps) {
  const { t } = useI18n();
  const { camera, size } = cam;
  /** The deck as drawn: connectors placed between their frames. */
  const shown = resolveConnectors(deck);
  const focusFrame = focus ? deck.items.find((i) => i.id === focus) : undefined;
  /** The open slide and what is on it; the rest steps back. */
  const onSlide = focus ? new Set([focus, ...membersOf(deck, focus).map((i) => i.id)]) : null;
  return (
    <div className="relative min-h-[24rem] lg:min-h-0">
      <div
        ref={cam.view}
        tabIndex={0}
        role="application"
        aria-label={t("studio.presentations.editor.canvas")}
        onPointerDown={pointer.onPointerDown}
        onPointerMove={pointer.onPointerMove}
        onPointerUp={pointer.onPointerUp}
        onPointerCancel={pointer.onPointerUp}
        onDoubleClick={pointer.onDoubleClick}
        onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
        onDrop={pointer.onDrop}
        onKeyDown={pointer.onKey}
        className="absolute inset-0 touch-none overflow-hidden rounded-2xl border border-slate-200 shadow-inner outline-none select-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-slate-700"
        style={{
          background: deck.background,
          backgroundImage: "radial-gradient(rgba(15, 59, 95, 0.07) 1px, transparent 1px)",
          backgroundSize: "22px 22px",
          cursor: placing ? "crosshair" : pointer.drag.current?.mode === "pan" ? "grabbing" : "grab",
        }}
      >
        {camera && (
          <DeckVideos videos={videos}>
            <AvatarLive.Provider value={{ stream: null, preview: deck.presenter?.previewUrl ?? null }}>
              <World
                shown={shown}
                camera={camera}
                size={size}
                imageBase={imageBase}
                edit={edit}
                draft={pointer.draft}
                sel={sel}
                onSlide={onSlide}
              />
            </AvatarLive.Provider>
          </DeckVideos>
        )}
      </div>
      {/* The open slide: what is edited, and the way back to all slides. */}
      {focusFrame && (
        <div className="absolute top-3 left-3 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-xl bg-white/95 py-1 pr-1 pl-3 text-xs shadow-lg ring-1 ring-sky-200 backdrop-blur dark:bg-slate-900/95 dark:ring-sky-900">
          <span className="min-w-0 truncate">
            <span className="font-semibold text-sky-700 dark:text-sky-300">
              {t("studio.presentations.focus.editing")}
            </span>{" "}
            {focusFrame.type === "frame" ? frameTitle(focusFrame.id) : ""}
          </span>
          <button
            type="button"
            onClick={close}
            className="shrink-0 rounded-lg bg-sky-600 px-2.5 py-1 font-medium text-white hover:bg-sky-700"
          >
            {t("studio.presentations.focus.back")}
          </button>
        </div>
      )}
      {/* View controls float on the canvas. */}
      <div className="absolute right-3 bottom-3 flex items-center gap-0.5 rounded-xl bg-white/90 p-1 shadow-lg ring-1 ring-slate-200 backdrop-blur dark:bg-slate-900/90 dark:ring-slate-700">
        <Tool short icon="minus" label={t("studio.presentations.editor.zoomOut")} onClick={() => cam.zoom(0.8)} />
        <Tool short icon="plus" label={t("studio.presentations.editor.zoomIn")} onClick={() => cam.zoom(1.25)} />
        <Tool
          short
          icon="fit"
          label={t("studio.presentations.editor.fit")}
          onClick={() => size.w && cam.setCamera(fit(bounds(shown.items), size, 0, 0.85))}
        />
      </div>
    </div>
  );
}
