"use client";

// Cutting a recording in the studio: the cut's state, playing it across parts, and the edits; the parts in `_parts/`.
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { LibraryItem } from "@academy/contracts";
import { itemTitle } from "@/components/studio/library";
import { Button, Card, ErrorText } from "@/components/ui";
import { formatTime } from "@/components/video-player";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import {
  addElement,
  backLink,
  locateIn,
  notReadyElement,
  renderCut,
  startsOf,
  stepPlayback,
  titleElement,
  loadCut,
  MIN_PART_MS,
  newKey,
  posterOf,
  saveElement,
  timelineElement,
  toolsElement,
  useHls,
  type Part,
  type Source,
} from "./_parts/cut-parts";

/**
 * Cutting a recording: split it, shorten or remove parts, reorder them and append other
 * recordings. The preview jumps over removed passages; saving renders a new version on the
 * server and leaves the original as it is.
 */
export default function CutRecordingPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [base, setBase] = useState<Source | null>(null);
  const [sources, setSources] = useState<Record<string, Source>>({});
  const [parts, setParts] = useState<Part[]>([]);
  const [history, setHistory] = useState<{ past: Part[][]; future: Part[][] }>({ past: [], future: [] });
  const [selected, setSelected] = useState(0);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loadedAsset, setLoadedAsset] = useState<string | null>(null);
  // The name the person typed; until then the default, built in the language as it is now (it may still be loading).
  const [typed, setTitle] = useState<string | null>(null);
  const title = typed ?? (base ? t("studio.editor.edited", { title: itemTitle(base) }) : "");
  const [library, setLibrary] = useState<LibraryItem[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notReady, setNotReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const partsRef = useRef(parts);
  partsRef.current = parts;
  const current = useRef(0);
  const pendingSeek = useRef<number | null>(null);
  const playingRef = useRef(false);
  playingRef.current = playing;

  // ── Loading ──
  useEffect(() => {
    if (!session) return;
    (async () => {
      const cut = await loadCut(session.token, id);
      if (!cut) {
        setNotReady(true);
        return;
      }
      const { video, initial, found } = cut;
      setBase(video);
      setSources(found);
      setParts(initial);
      setLoadedAsset(initial[0]!.assetId);
      pendingSeek.current = initial[0]!.startMs;
    })().catch((e: unknown) => setError(errorText(e)));
  }, [session, id, errorText]);

  useHls(videoRef, loadedAsset ? (sources[loadedAsset]?.playbackUrl ?? null) : null);

  // ── Time: positions in the new version ("output") vs. in a source recording ──
  const starts = useMemo(() => startsOf(parts), [parts]);
  const total = parts.reduce((n, p) => n + (p.endMs - p.startMs), 0);

  const locate = useCallback((outMs: number) => locateIn(partsRef.current, outMs), []);

  /** Moves the playhead; switches the player to another recording when the part comes from one. */
  const seek = useCallback(
    (outMs: number) => {
      const { i, srcMs } = locate(outMs);
      const part = partsRef.current[i];
      if (!part) return;
      current.current = i;
      setPlayhead(outMs);
      if (part.assetId !== loadedAsset) {
        pendingSeek.current = srcMs;
        setLoadedAsset(part.assetId);
      } else if (videoRef.current) videoRef.current.currentTime = srcMs / 1000;
    },
    [locate, loadedAsset],
  );

  // Once another recording is loaded: jump to where the part starts, and keep playing.
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const ready = () => {
      if (pendingSeek.current !== null) el.currentTime = pendingSeek.current / 1000;
      pendingSeek.current = null;
      if (playingRef.current) void el.play();
    };
    el.addEventListener("loadedmetadata", ready);
    return () => el.removeEventListener("loadedmetadata", ready);
    // The player only exists once the recording has loaded.
  }, [base]);

  // While playing: follow the playhead and skip from the end of one part to the start of the next.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      if (!stepPlayback({ videoRef, partsRef, current, pendingSeek, setPlaying, setPlayhead, setLoadedAsset })) return;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  function togglePlay() {
    const el = videoRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
      return;
    }
    if (playhead >= total - 50) seek(0);
    else seek(playhead);
    setPlaying(true);
    void el.play();
  }

  // ── Editing ──
  function commit(next: Part[], select = selected, at = playhead) {
    setHistory((h) => ({ past: [...h.past.slice(-50), parts], future: [] }));
    setParts(next);
    partsRef.current = next;
    setSelected(Math.max(0, Math.min(select, next.length - 1)));
    const len = next.reduce((n, p) => n + (p.endMs - p.startMs), 0);
    seek(Math.min(at, Math.max(0, len - 1)));
  }

  function split() {
    const { i, srcMs } = locate(playhead);
    const p = parts[i]!;
    if (srcMs - p.startMs < MIN_PART_MS || p.endMs - srcMs < MIN_PART_MS) return;
    commit(
      [...parts.slice(0, i), { ...p, endMs: srcMs }, { ...p, key: newKey(), startMs: srcMs }, ...parts.slice(i + 1)],
      i + 1,
    );
  }

  function trim(side: "start" | "end") {
    const { i, srcMs } = locate(playhead);
    const p = parts[i]!;
    if (side === "start" && p.endMs - srcMs >= MIN_PART_MS)
      commit(
        parts.map((x, k) => (k === i ? { ...x, startMs: srcMs } : x)),
        i,
        starts[i],
      );
    if (side === "end" && srcMs - p.startMs >= MIN_PART_MS)
      commit(
        parts.map((x, k) => (k === i ? { ...x, endMs: srcMs } : x)),
        i,
        playhead,
      );
  }

  function remove() {
    if (parts.length < 2) return;
    commit(
      parts.filter((_, k) => k !== selected),
      selected,
      starts[selected],
    );
  }

  function move(by: -1 | 1) {
    const to = selected + by;
    if (to < 0 || to >= parts.length) return;
    const next = [...parts];
    [next[selected], next[to]] = [next[to]!, next[selected]!];
    commit(next, to, 0);
  }

  function undo() {
    const prev = history.past.at(-1);
    if (!prev) return;
    setHistory({ past: history.past.slice(0, -1), future: [parts, ...history.future] });
    setParts(prev);
    partsRef.current = prev;
    setSelected(0);
    seek(0);
  }

  function redo() {
    const next = history.future[0];
    if (!next) return;
    setHistory({ past: [...history.past, parts], future: history.future.slice(1) });
    setParts(next);
    partsRef.current = next;
    setSelected(0);
    seek(0);
  }

  async function openAdd() {
    setAdding(true);
    if (library || !session) return;
    try {
      setLibrary((await api.library(session.token)).videos);
    } catch (e) {
      setError(errorText(e));
    }
  }

  function append(item: LibraryItem) {
    if (!item.durationMs) return;
    setSources((s) => ({ ...s, [item.id]: item }));
    setAdding(false);
    commit([...parts, { key: newKey(), assetId: item.id, startMs: 0, endMs: item.durationMs }], parts.length, total);
  }

  async function save() {
    if (!session || !base) return;
    setSaving(true);
    setError(null);
    try {
      await renderCut(session.token, base.id, title, parts);
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  function clickTimeline(e: MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const outMs = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * total;
    setSelected(locate(outMs).i);
    seek(outMs);
  }

  if (notReady) return notReadyElement(t);
  if (!base)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;

  const loaded = loadedAsset ? sources[loadedAsset] : undefined;
  const choices = (library ?? []).filter((v) => v.status === "ready" && v.kind === base.kind && v.durationMs);
  return (
    <div className="space-y-6">
      {backLink(t)}
      {titleElement(t, base)}

      <div className="overflow-hidden rounded-xl bg-slate-900">
        <video
          ref={videoRef}
          playsInline
          preload="auto"
          poster={posterOf(loaded)}
          onClick={togglePlay}
          className="mx-auto aspect-video max-h-[60vh] w-full object-contain"
        />
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={togglePlay} className="min-w-28">
            {playing ? t("studio.editor.pause") : t("studio.editor.play")}
          </Button>
          <span className="font-mono text-sm tabular-nums text-slate-600 dark:text-slate-300">
            {formatTime(playhead)} / {formatTime(total)}
          </span>
          <span className="text-sm text-slate-500">{t("studio.editor.parts", { count: parts.length })}</span>
        </div>

        {timelineElement(t, { parts, sources, selected, total, playhead, clickTimeline, seek, togglePlay })}

        {toolsElement(t, {
          parts,
          selected,
          history,
          adding,
          setAdding,
          split,
          trim,
          remove,
          move,
          undo,
          redo,
          openAdd,
        })}

        {addElement(t, { adding, library, choices, append })}
      </Card>

      {saveElement(t, { title, setTitle, error, saved, saving, save, total })}
    </div>
  );
}
