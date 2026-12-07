"use client";

// The PDF viewer: a PDF presentation shown page by page, with page pictures, keys, swipe and full screen.

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Button, ErrorText } from "@/components/ui";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { openPdf, renderPage } from "@/lib/pdf";
import { leaveAtEdge, type ArrowDirection, type SlideNav } from "@/lib/slide-nav";
import { useErrorText } from "@/lib/use-error-text";
import { useSize } from "./deck-player";
import { opensAtEnd, useEndOnce, usePlayerNav } from "./player-nav";

const SMALL = "px-2 py-1 text-xs text-slate-200 hover:bg-slate-800";

/** A small picture of one page, drawn when it scrolls into view. */
function Thumb({ doc, n, active, onPick }: { doc: PDFDocumentProxy; n: number; active: boolean; onPick: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = button.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (!e!.isIntersecting || !canvas.current) return;
      io.disconnect();
      void renderPage(doc, n, canvas.current, 112, 80).catch(() => {});
    });
    io.observe(el);
    return () => io.disconnect();
  }, [doc, n]);
  useEffect(() => {
    if (active) button.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <button
      ref={button}
      type="button"
      onClick={onPick}
      aria-current={active ? "page" : undefined}
      className={`grid h-20 w-28 shrink-0 place-items-center rounded bg-white ${active ? "ring-2 ring-teal-400" : "opacity-70 hover:opacity-100"}`}
    >
      <canvas ref={canvas} />
      <span className="sr-only">{n}</span>
    </button>
  );
}

/**
 * A PDF shown one page at a time, with page pictures to jump to. `onEnd` runs on the last page; `onSlide` follows the
 * page shown (from 0). In a lesson, `onNav`, `onEdge` and `atEnd` work as in the deck player (see lib/slide-nav).
 */
export function PdfViewer({
  fileUrl,
  onEnd,
  start,
  onSlide,
  follow,
  stageRole,
  thumbnails = true,
  controls = true,
  className = "",
  onNav,
  onEdge,
  atEnd,
}: {
  fileUrl: string;
  onEnd?: () => void;
  /** Page to open at (from 0). */
  start?: number;
  onSlide?: (page: number) => void;
  /** Page someone else is on (from 0, e.g. the presenter in a live session): shown whenever it changes. */
  follow?: number;
  /** Marks the page picture for a live session's recording (see StageRecorder). */
  stageRole?: string;
  /** Page pictures to jump to, and an own full-screen button (off where the page around it has one). */
  thumbnails?: boolean;
  /** Previous / next and the position; off for people who only follow. */
  controls?: boolean;
  className?: string;
  /** The page state for the lesson room's arrows (null once the viewer goes). */
  onNav?: (nav: SlideNav | null) => void;
  /** The keyboard went past the first or last page (not while the viewer itself is full screen). */
  onEdge?: (dir: ArrowDirection) => void;
  /** Open on the last page (the learner came back from the next lesson); `start` wins. */
  atEnd?: boolean;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(Math.max(1, (start ?? 0) + 1));
  const [error, setError] = useState<string | null>(null);
  const [box, size] = useSize<HTMLDivElement>();
  const shell = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const touch = useRef<number | null>(null);
  const [fromEnd] = useState(() => opensAtEnd(start, atEnd));

  useEffect(() => {
    let live = true;
    let opened: PDFDocumentProxy | null = null;
    openPdf({ url: apiUrl(fileUrl) }).then(
      (d) => {
        opened = d;
        if (live) {
          setDoc(d);
          setPage((p) => (fromEnd ? d.numPages : Math.min(p, d.numPages)));
        } else void d.loadingTask.destroy();
      },
      (e: unknown) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
      void opened?.loadingTask.destroy();
    };
    // errorText changes every render; reload only for another file.
  }, [fileUrl, errorText, fromEnd]);

  useEffect(() => {
    if (!doc || !canvas.current || !size.w) return;
    void renderPage(doc, page, canvas.current, size.w, size.h).catch(() => {});
  }, [doc, page, size]);

  useEffect(() => {
    onSlide?.(page - 1);
  }, [page, onSlide]);

  useEffect(() => {
    if (follow !== undefined) setPage(Math.max(1, Math.min(doc?.numPages ?? follow + 1, follow + 1)));
  }, [follow, doc]);

  useEndOnce(page, 1, doc?.numPages ?? -1, onEnd, fromEnd);

  const go = useCallback((n: number) => setPage((p) => Math.max(1, Math.min(doc?.numPages ?? p, n))), [doc]);
  const fullscreen = () =>
    document.fullscreenElement ? void document.exitFullscreen() : void shell.current?.requestFullscreen?.();

  const edges = { canPrev: page > 1, canNext: page < (doc?.numPages ?? 0) };
  usePlayerNav(
    edges,
    () => go(page - 1),
    () => go(page + 1),
    onNav,
  );

  /** Arrow keys page like the lesson room's arrows: past the first or last page on to the neighbouring lesson. */
  const onKey = (e: KeyboardEvent) => {
    if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key)) {
      if (edges.canNext || !leaveAtEdge(onEdge, "next", shell.current)) go(page + 1);
    } else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) {
      if (edges.canPrev || !leaveAtEdge(onEdge, "prev", shell.current)) go(page - 1);
    } else if (e.key === "Home") go(1);
    else if (e.key === "End") go(doc?.numPages ?? 1);
    else if (e.key === "f") fullscreen();
    else return;
    e.preventDefault();
  };
  const swipe = (e: TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (start === null) return;
    const dx = e.changedTouches[0]!.clientX - start;
    if (Math.abs(dx) > 40) go(page + (dx < 0 ? 1 : -1));
  };

  if (error) return <ErrorText error={error} />;
  const total = doc?.numPages ?? 0;
  return (
    <div ref={shell} className={`flex flex-col bg-slate-900 ${className}`}>
      <div
        ref={box}
        tabIndex={0}
        role="region"
        aria-label={t("studio.presentations.player.position", { n: page, total })}
        onKeyDown={onKey}
        onClick={() => go(page + 1)}
        onTouchStart={(e) => (touch.current = e.touches[0]!.clientX)}
        onTouchEnd={swipe}
        className="relative grid min-h-0 flex-1 cursor-pointer place-items-center overflow-hidden outline-none"
      >
        <canvas ref={canvas} data-stage={stageRole} className="bg-white shadow-lg" />
      </div>
      {thumbnails && doc && total > 1 && (
        <div className="flex gap-2 overflow-x-auto bg-slate-950 px-3 py-2">
          {Array.from({ length: Math.min(total, 500) }, (_, i) => (
            <Thumb key={i} doc={doc} n={i + 1} active={page === i + 1} onPick={() => go(i + 1)} />
          ))}
        </div>
      )}
      <div className="h-1 bg-slate-700" aria-hidden>
        <div
          className="h-full bg-teal-400 transition-[width]"
          style={{ width: `${total ? (page / total) * 100 : 0}%` }}
        />
      </div>
      {controls && (
        <div className="flex flex-wrap items-center gap-2 bg-slate-950 px-3 py-2 text-sm text-slate-200">
          <Button variant="ghost" className={SMALL} onClick={() => go(page - 1)} disabled={page <= 1}>
            {t("studio.presentations.player.previous")}
          </Button>
          <span className="tabular-nums" role="status">
            {t("studio.presentations.player.position", { n: page, total })}
          </span>
          <Button variant="ghost" className={SMALL} onClick={() => go(page + 1)} disabled={page >= total}>
            {t("studio.presentations.player.next")}
          </Button>
          <span className="flex-1" />
          {thumbnails && (
            <Button variant="ghost" className={SMALL} onClick={fullscreen}>
              {t("studio.presentations.player.fullscreen")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
