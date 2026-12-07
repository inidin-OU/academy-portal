"use client";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { CreativeBoardScene } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import type { ToolPlace } from "./canvas-files";

const Canvas = dynamic(() => import("./board-canvas"), { ssr: false });
export interface CanvasMark {
  id: string;
  n?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  state: "open" | "resolved" | "draft";
}
type Rect = { x: number; y: number; width: number; height: number };

/**
 * A saved canvas (a submission or an interim state, ADR 0111) with its tiles and files, and the
 * places feedback marks on it. Whoever may comment draws a frame around a place; marks keep to the
 * canvas's own coordinates, so they stay on their spot while the view moves.
 */
export function CanvasVersion({
  scene,
  title,
  place,
  marks = [],
  canMark = false,
  onMark,
  focus,
}: {
  scene: CreativeBoardScene;
  title: string;
  place?: ToolPlace;
  marks?: CanvasMark[];
  canMark?: boolean;
  onMark?: (r: Rect) => void;
  focus?: { at: Rect; n: number } | null;
}) {
  const { t } = useI18n();
  // Callers may build the place anew on each render; the tiles' files load once per place.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Keeps the first `place` object while all four of its fields stay the same, so a rebuilt copy does not reload the tiles' files.
  const stable = useMemo(() => place, [place?.token, place?.spaceId, place?.artifactId, place?.versionId]);
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [view, setView] = useState({ scrollX: 0, scrollY: 0, zoom: 1 });
  const [marking, setMarking] = useState(false),
    [drag, setDrag] = useState<Rect | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null),
    box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!api) return;
    const s = api.getAppState();
    setView({ scrollX: s.scrollX, scrollY: s.scrollY, zoom: s.zoom.value });
    return api.onScrollChange((scrollX, scrollY, zoom) => setView({ scrollX, scrollY, zoom: zoom.value }));
  }, [api]);
  // A comment's place is brought into the middle of the view.
  useEffect(() => {
    if (!api || !focus) return;
    const s = api.getAppState(),
      { at } = focus;
    const zoom = Math.max(0.1, Math.min(2, 0.7 * Math.min(s.width / at.width, s.height / at.height)));
    api.updateScene({
      appState: {
        zoom: { value: zoom as never },
        scrollX: s.width / (2 * zoom) - (at.x + at.width / 2),
        scrollY: s.height / (2 * zoom) - (at.y + at.height / 2),
      },
    });
  }, [api, focus]);
  const screen = (r: Rect) => ({
    left: (r.x + view.scrollX) * view.zoom,
    top: (r.y + view.scrollY) * view.zoom,
    width: r.width * view.zoom,
    height: r.height * view.zoom,
  });
  const toScene = (e: ReactPointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / view.zoom - view.scrollX, y: (e.clientY - r.top) / view.zoom - view.scrollY };
  };
  const span = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  });
  const shown = drag
    ? [...marks.filter((m) => m.state !== "draft"), { id: "drag", ...drag, state: "draft" as const }]
    : marks;
  return (
    <div className="space-y-2">
      {canMark && onMark && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button
            type="button"
            aria-pressed={marking}
            onClick={() => setMarking((v) => !v)}
            className={`rounded-md border px-3 py-1 ${marking ? "border-amber-500 bg-amber-50 text-amber-900" : "border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900"}`}
          >
            {t("creative.reviews.markPlace")}
          </button>
          <span className="text-slate-500">
            {t(marking ? "creative.reviews.markPlaceHint" : "creative.reviews.markPlaceOff")}
          </span>
        </div>
      )}
      <div ref={box} className="relative">
        {/* Excalidraw's own layers stay inside their box, so the marks lie above them. */}
        <div className="isolate">
          <Canvas
            scene={scene}
            editable={false}
            name={title}
            tools
            place={stable}
            onApi={setApi}
            className="h-[70vh]"
          />
        </div>
        <div
          className={`absolute inset-0 z-10 overflow-hidden ${marking ? "cursor-crosshair touch-none" : "pointer-events-none"}`}
          onPointerDown={(e) => {
            if (!marking) return;
            start.current = toScene(e);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* the pointer is gone already */
            }
          }}
          onPointerMove={(e) => {
            if (start.current) setDrag(span(start.current, toScene(e)));
          }}
          onPointerUp={(e) => {
            const a = start.current;
            start.current = null;
            setDrag(null);
            if (!a) return;
            const r = span(a, toScene(e));
            if (r.width * view.zoom > 6 && r.height * view.zoom > 6) {
              onMark?.(r);
              setMarking(false);
            }
          }}
          onPointerCancel={() => {
            start.current = null;
            setDrag(null);
          }}
        >
          {shown.map((m) => (
            <div
              key={m.id}
              className={`pointer-events-none absolute rounded border-2 ${m.state === "draft" ? "border-blue-600 bg-blue-500/15" : m.state === "resolved" ? "border-green-600 bg-green-500/10" : "border-amber-600 bg-amber-400/20"}`}
              style={screen(m)}
            >
              {m.n && (
                <span className="absolute -top-3 -left-3 flex size-6 items-center justify-center rounded-full bg-amber-600 text-xs font-semibold text-white">
                  {m.n}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
