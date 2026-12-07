"use client";

/** What PresentationVideoDialog and its parts share. */

import { useEffect, useRef, useState } from "react";
import { toBlob } from "html-to-image";
import {
  type CanvasDeck,
  type DeckFrame,
  type DeckItem,
  type Presentation,
  type VideoProvider,
} from "@academy/contracts";
import { apiUrl } from "@/lib/api";
import { clicksOf, fit, shownAt, worldTransform } from "@/lib/deck";
import { openPdf } from "@/lib/pdf";
import { DeckItems, type ItemState } from "../deck-item";

/**
 * A presentation as an avatar video (ADR 0171). Three ways, one or several at once to compare them:
 * Synthesia and HeyGen each get a picture of every slide (drawn here in the browser) as a scene's
 * background with the avatar saying that slide's text; HeyGen's Video Agent gets a brief written from
 * the slides and makes a video of its own design. The videos land in the Studio's library.
 */

export type Way = "synthesia" | "heygen" | "agent";
export const WAYS: Way[] = ["synthesia", "heygen", "agent"];
export const DIALOG = "fixed inset-0 z-[60] grid place-items-center bg-slate-950/50 p-4 backdrop-blur-sm";
export const SMALL = "px-2.5 py-1 text-xs";
/** Video size of the slides' pictures. */
export const W = 1920;
export const H = 1080;
/** The most scenes a video takes at either provider; HeyGen's agent takes 20 files. */
export const MAX_SLIDES = 50;
export const MAX_AGENT_FILES = 20;

export interface Slide {
  title: string;
  script: string;
  /** Canvas: the frame shown. */
  frame?: DeckFrame;
  /** PDF: the page (from 1). */
  page?: number;
}

export const providerOf = (w: Way): VideoProvider => (w === "synthesia" ? "synthesia" : "heygen");

/** A PDF page as a 1920 × 1080 picture: fitted in, on white. */
export async function pdfPicture(
  fileUrl: string,
  page: number,
  doc?: Awaited<ReturnType<typeof openPdf>>,
): Promise<Blob> {
  const pdf = doc ?? (await openPdf({ url: apiUrl(fileUrl) }));
  const p = await pdf.getPage(page);
  const base = p.getViewport({ scale: 1 });
  const viewport = p.getViewport({ scale: Math.min(W / base.width, H / base.height) });
  const sheet = document.createElement("canvas");
  sheet.width = Math.floor(viewport.width);
  sheet.height = Math.floor(viewport.height);
  await p.render({ canvas: sheet, viewport }).promise;
  const out = document.createElement("canvas");
  out.width = W;
  out.height = H;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(sheet, Math.round((W - sheet.width) / 2), Math.round((H - sheet.height) / 2));
  return new Promise((resolve, reject) =>
    out.toBlob((b) => (b ? resolve(b) : reject(new Error("picture"))), "image/png"),
  );
}

/** Waits until every picture inside `el` has loaded (or failed). */
export async function picturesLoaded(el: HTMLElement) {
  await Promise.all(
    [...el.querySelectorAll("img")].map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => {}))),
  );
}

/**
 * Draws the slides of a canvas deck one after another out of sight, each as it ends (all its clicks
 * done), and hands over a 1920 × 1080 picture of each.
 */
export function DeckStills({
  deck,
  imageBase,
  frames,
  onPicture,
  onError,
}: {
  deck: CanvasDeck;
  imageBase: string;
  frames: DeckFrame[];
  onPicture: (n: number, picture: Blob) => Promise<void>;
  onError: (err: unknown) => void;
}) {
  const [n, setN] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || n >= frames.length) return;
    let gone = false;
    void (async () => {
      try {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        await picturesLoaded(el);
        const options = { width: W, height: H, pixelRatio: 1, backgroundColor: deck.background };
        const picture =
          (await toBlob(el, options).catch(() => null)) ?? (await toBlob(el, { ...options, skipFonts: true }));
        if (!picture) throw new Error("the slide could not be drawn");
        if (gone) return;
        await onPicture(n, picture);
        if (!gone) setN(n + 1);
      } catch (err) {
        if (!gone) onError(err);
      }
    })();
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- draws one slide per step of n; the callbacks come new from the parent's render and the deck stays fixed while it runs, so rerunning would hand over the same slide twice
  }, [n]);
  const frame = frames[n];
  if (!frame) return null;
  const camera = fit(frame, { w: W, h: H }, frame.rotation, 1);
  const stateOf = (item: DeckItem): ItemState =>
    item.parent ? { hidden: !shownAt(item, clicksOf(deck, item.parent)), clicks: clicksOf(deck, item.parent) } : {};
  return (
    <div className="pointer-events-none fixed top-0 -left-[30000px]" aria-hidden>
      <div ref={box} className="relative overflow-hidden" style={{ width: W, height: H, background: deck.background }}>
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{ transform: worldTransform(camera, { w: W, h: H }) }}
        >
          <DeckItems deck={deck} imageBase={imageBase} stateOf={stateOf} />
        </div>
      </div>
    </div>
  );
}

/** What PresentationVideoDialog is given. */
export interface Props {
  presentation: Presentation;
  onClose: () => void;
}
