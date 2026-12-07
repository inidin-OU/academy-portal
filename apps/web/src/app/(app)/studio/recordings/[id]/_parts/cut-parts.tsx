"use client";

// The recording cutter's parts (studio/recordings/[id]/page.tsx): its parts and sources, loading a recording to
// cut, the HLS player, and the timeline, the editing buttons, adding a recording and saving the new version.
import Link from "next/link";
import { useEffect, useRef, type MouseEvent, type RefObject } from "react";
import type { LibraryItem, VideoAsset } from "@academy/contracts";
import { itemTitle } from "@/components/studio/library";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { formatTime } from "@/components/video-player";
import { api, apiUrl } from "@/lib/api";
import { attachHls, streamIdentity } from "@/lib/hls";
import type { I18n } from "@/lib/i18n";

/** One kept stretch of a source recording, in the order the new version plays them. */
export interface Part {
  key: string;
  assetId: string;
  startMs: number;
  endMs: number;
}

/** What the editor uses of a source recording. */
export type Source = Pick<
  VideoAsset,
  "id" | "kind" | "playbackUrl" | "durationMs" | "waveformUrl" | "thumbnailUrl" | "title" | "originalFilename"
>;

/** The shortest part a cut may leave. */
export const MIN_PART_MS = 200;
/** The editor's small buttons. */
export const SMALL = "px-3 py-1.5 text-xs";
let keys = 0;
/** A new part's key. */
export const newKey = () => `p${++keys}`;

/** Plays an HLS stream in `video` (see attachHls). The editor needs every frame, so no level cap. */
export function useHls(video: RefObject<HTMLVideoElement | null>, url: string | null) {
  // A newly signed address of the same recording keeps the player as it is (see streamIdentity).
  const latest = useRef(url);
  latest.current = url;
  const identity = url ? streamIdentity(url) : null;
  useEffect(() => {
    const el = video.current;
    if (!el || !latest.current) return;
    let destroy: (() => void) | undefined;
    let gone = false;
    void attachHls(el, apiUrl(latest.current), { capToPlayerSize: false }).then((stop) =>
      gone ? stop() : (destroy = stop),
    );
    return () => {
      gone = true;
      destroy?.();
    };
  }, [video, identity]);
}

/** A recording to cut: itself, its parts (its earlier cut, or all of it) and every recording they come from. */
export async function loadCut(token: string, id: string) {
  const { video } = await api.getVideo(token, id);
  if (video.status !== "ready" || !video.durationMs) return null;
  const initial: Part[] = video.edits?.length
    ? video.edits.map((e) => ({ ...e, key: newKey() }))
    : [{ key: newKey(), assetId: video.id, startMs: 0, endMs: video.durationMs }];
  const found: Record<string, Source> = { [video.id]: video };
  for (const assetId of new Set(initial.map((p) => p.assetId))) {
    if (!found[assetId]) found[assetId] = (await api.getVideo(token, assetId)).video;
  }
  return { video, initial, found };
}

/** The player's poster: the loaded recording's picture, else its waveform. */
export const posterOf = (loaded: Source | undefined) =>
  loaded
    ? loaded.thumbnailUrl
      ? apiUrl(loaded.thumbnailUrl)
      : loaded.waveformUrl
        ? apiUrl(loaded.waveformUrl)
        : undefined
    : undefined;

/** What the timeline shows and does: the parts and their sources, the selection, the time, seeking and playing. */
export interface Timeline {
  parts: Part[];
  sources: Record<string, Source>;
  selected: number;
  total: number;
  playhead: number;
  clickTimeline: (e: MouseEvent<HTMLDivElement>) => void;
  seek: (outMs: number) => void;
  togglePlay: () => void;
}

/** The timeline: the parts as waveform strips (the selected one ringed) and the playhead; arrows and space work. */
export function timelineElement(
  t: I18n["t"],
  { parts, sources, selected, total, playhead, clickTimeline, seek, togglePlay }: Timeline,
) {
  return (
    <div
      role="slider"
      aria-label={t("studio.editor.length", { time: formatTime(total) })}
      aria-valuemin={0}
      aria-valuemax={Math.round(total / 1000)}
      aria-valuenow={Math.round(playhead / 1000)}
      tabIndex={0}
      onClick={clickTimeline}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") seek(Math.min(total, playhead + 1000));
        if (e.key === "ArrowLeft") seek(Math.max(0, playhead - 1000));
        if (e.key === " ") {
          e.preventDefault();
          togglePlay();
        }
      }}
      className="relative flex h-20 cursor-pointer gap-0.5 overflow-hidden rounded-lg bg-slate-100 select-none focus-visible:outline-2 focus-visible:outline-brand-500 dark:bg-slate-800"
    >
      {parts.map((p, i) => {
        const src = sources[p.assetId];
        const len = p.endMs - p.startMs;
        const srcLen = src?.durationMs ?? len;
        return (
          <div
            key={p.key}
            className={`relative h-full shrink-0 bg-teal-50 bg-no-repeat dark:bg-teal-950/40 ${i === selected ? "ring-2 ring-brand-500 ring-inset" : ""}`}
            style={{
              width: `${(len / Math.max(total, 1)) * 100}%`,
              ...(src?.waveformUrl
                ? {
                    backgroundImage: `url(${apiUrl(src.waveformUrl)})`,
                    backgroundSize: `${(srcLen / len) * 100}% 100%`,
                    backgroundPositionX: srcLen > len ? `${(p.startMs / (srcLen - len)) * 100}%` : "0%",
                  }
                : {}),
            }}
          >
            {parts.length > 1 && (
              <span className="absolute top-1 left-1 rounded bg-white/80 px-1 text-[10px] font-medium text-slate-700">
                {i + 1}
              </span>
            )}
          </div>
        );
      })}
      <div
        className="pointer-events-none absolute inset-y-0 w-0.5 bg-red-500"
        style={{ left: `${(playhead / Math.max(total, 1)) * 100}%` }}
        aria-hidden
      />
    </div>
  );
}

/** What the editing buttons need: the parts and selection, the history, adding, and the edits. */
export interface Tools {
  parts: Part[];
  selected: number;
  history: { past: Part[][]; future: Part[][] };
  adding: boolean;
  setAdding: (on: boolean) => void;
  split: () => void;
  trim: (side: "start" | "end") => void;
  remove: () => void;
  move: (by: -1 | 1) => void;
  undo: () => void;
  redo: () => void;
  openAdd: () => Promise<void>;
}

/** The editing buttons: split, trim, remove, move, undo, redo, and add a recording. */
export function toolsElement(
  t: I18n["t"],
  { parts, selected, history, adding, setAdding, split, trim, remove, move, undo, redo, openAdd }: Tools,
) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" className={SMALL} onClick={split}>
        {t("studio.editor.split")}
      </Button>
      <Button variant="secondary" className={SMALL} onClick={() => trim("start")}>
        {t("studio.editor.trimStart")}
      </Button>
      <Button variant="secondary" className={SMALL} onClick={() => trim("end")}>
        {t("studio.editor.trimEnd")}
      </Button>
      <Button variant="secondary" className={`${SMALL} text-red-600`} onClick={remove} disabled={parts.length < 2}>
        {t("studio.editor.remove")}
      </Button>
      <Button variant="ghost" className={SMALL} onClick={() => move(-1)} disabled={selected === 0}>
        {t("studio.editor.moveLeft")}
      </Button>
      <Button variant="ghost" className={SMALL} onClick={() => move(1)} disabled={selected >= parts.length - 1}>
        {t("studio.editor.moveRight")}
      </Button>
      <Button variant="ghost" className={SMALL} onClick={undo} disabled={history.past.length === 0}>
        {t("studio.editor.undo")}
      </Button>
      <Button variant="ghost" className={SMALL} onClick={redo} disabled={history.future.length === 0}>
        {t("studio.editor.redo")}
      </Button>
      <Button variant="ghost" className={SMALL} onClick={() => (adding ? setAdding(false) : void openAdd())}>
        {t("studio.editor.add")}
      </Button>
    </div>
  );
}

/** What adding a recording needs: whether it is open, the library (once loaded), the recordings that fit, adding. */
export interface Add {
  adding: boolean;
  library: LibraryItem[] | null;
  choices: LibraryItem[];
  append: (item: LibraryItem) => void;
}

/** The recordings that can be appended (ready, of the same kind), once the library has loaded. */
export function addElement(t: I18n["t"], { adding, library, choices, append }: Add) {
  return (
    adding &&
    library && (
      <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
        {choices.length === 0 ? (
          <p className="text-sm text-slate-500">{t("studio.editor.addNone")}</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {choices.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 truncate">{itemTitle(v)}</span>
                <span className="flex shrink-0 items-center gap-2 text-slate-500">
                  {formatTime(v.durationMs ?? 0)}
                  <Button variant="secondary" className={SMALL} onClick={() => append(v)}>
                    {t("studio.editor.add")}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  );
}

/** What saving needs: the new version's title, an error, whether it is saved or saving, and its length. */
export interface Save {
  title: string;
  setTitle: (title: string) => void;
  error: string | null;
  saved: boolean;
  saving: boolean;
  save: () => Promise<void>;
  total: number;
}

/** Saving: the new version's title, then saving it (or that it is saved, with the way back). */
export function saveElement(t: I18n["t"], { title, setTitle, error, saved, saving, save, total }: Save) {
  return (
    <Card className="space-y-3">
      <Field label={t("studio.editor.saveTitle")}>
        <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <ErrorText error={error} />
      {saved ? (
        <p role="status" className="text-sm text-teal-700 dark:text-teal-300">
          {t("studio.editor.saved")}{" "}
          <Link href="/studio" className="font-medium underline">
            {t("studio.editor.back")}
          </Link>
        </p>
      ) : (
        <Button onClick={save} disabled={saving || !title.trim() || total < MIN_PART_MS}>
          {t("studio.editor.save")}
        </Button>
      )}
    </Card>
  );
}

/** Where each part starts in the new version. */
export function startsOf(parts: Part[]) {
  const out: number[] = [];
  let at = 0;
  for (const p of parts) {
    out.push(at);
    at += p.endMs - p.startMs;
  }
  return out;
}

/** A moment of the new version as a part and the moment in its source recording. */
export function locateIn(list: Part[], outMs: number) {
  let at = 0;
  for (let i = 0; i < list.length; i++) {
    const len = list[i]!.endMs - list[i]!.startMs;
    if (outMs < at + len || i === list.length - 1)
      return { i, srcMs: list[i]!.startMs + Math.min(Math.max(outMs - at, 0), len) };
    at += len;
  }
  return { i: 0, srcMs: 0 };
}

/** What following the playback works with: the player, the parts, the part playing, a seek waiting, and the state. */
export interface Playback {
  videoRef: RefObject<HTMLVideoElement | null>;
  partsRef: RefObject<Part[]>;
  current: RefObject<number>;
  pendingSeek: RefObject<number | null>;
  setPlaying: (on: boolean) => void;
  setPlayhead: (ms: number) => void;
  setLoadedAsset: (id: string | null) => void;
}

/**
 * One frame of playing: the playhead follows, and the end of a part skips to the next one (in another recording,
 * once that is loaded). False once the last part has ended and playing stopped.
 */
export function stepPlayback({
  videoRef,
  partsRef,
  current,
  pendingSeek,
  setPlaying,
  setPlayhead,
  setLoadedAsset,
}: Playback) {
  const el = videoRef.current;
  const list = partsRef.current;
  const i = current.current;
  const part = list[i];
  if (el && part && pendingSeek.current === null) {
    const ms = el.currentTime * 1000;
    if (ms >= part.endMs - 20 || el.ended) {
      const next = list[i + 1];
      if (!next) {
        el.pause();
        setPlaying(false);
        setPlayhead(list.reduce((n, p) => n + (p.endMs - p.startMs), 0));
        return false;
      }
      current.current = i + 1;
      if (next.assetId === part.assetId) el.currentTime = next.startMs / 1000;
      else {
        pendingSeek.current = next.startMs;
        setLoadedAsset(next.assetId);
      }
    } else {
      let at = 0;
      for (let k = 0; k < i; k++) at += list[k]!.endMs - list[k]!.startMs;
      setPlayhead(at + Math.max(0, ms - part.startMs));
    }
  }
  return true;
}

/** Renders the new version on the server: its title and the kept parts (whole milliseconds). */
export const renderCut = (token: string, baseId: string, title: string, parts: Part[]) =>
  api.renderVideo(token, baseId, {
    title: title.trim(),
    segments: parts.map(({ assetId, startMs, endMs }) => ({
      assetId,
      startMs: Math.round(startMs),
      endMs: Math.round(endMs),
    })),
  });

/** The way back to the studio. */
export function backLink(t: I18n["t"]) {
  return (
    <Link href="/studio" className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
      {t("studio.editor.back")}
    </Link>
  );
}

/** A recording that can't be cut yet (still processing, or without a length). */
export function notReadyElement(t: I18n["t"]) {
  return (
    <div className="space-y-4">
      {backLink(t)}
      <p className="text-sm text-slate-500">{t("studio.editor.notReady")}</p>
    </div>
  );
}

/** The editor's title (the recording's) and what it does. */
export function titleElement(t: I18n["t"], base: Source) {
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight break-words text-brand-600 sm:text-3xl">
        {t("studio.editor.title", { title: itemTitle(base) })}
      </h1>
      <p className="mt-1 max-w-3xl text-sm text-slate-500">{t("studio.editor.hint")}</p>
    </div>
  );
}
