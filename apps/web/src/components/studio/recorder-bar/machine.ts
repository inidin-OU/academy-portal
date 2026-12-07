/**
 * The Studio recorder's state as data: one state object, the events that change it and the derived values the
 * panels show. Pure, so every transition can be tested without a browser.
 */

import type { CameraBackground } from "@/lib/camera-background";
import type { FloatingHost } from "@/lib/floating-window";
import { markColors, type MarkTool, type RecordingMode } from "@/lib/studio-recorder";
import type { Mark } from "../annotation-overlay";

/** Where a recording stands: choosing what to record, getting the devices, counting down, recording, reviewing. */
export type Phase = "choose" | "preparing" | "countdown" | "recording" | "review";

/** Whether the browser lets the Academy use the camera (null until asked). */
export type CameraAccess = "granted" | "prompt" | "denied" | null;

/** A finished recording and the blob address the review plays and downloads it from. */
export interface Take {
  blob: Blob;
  url: string;
}

/** Everything the recorder shows. Flat, so an event that changes nothing leaves the same object. */
export interface RecorderState {
  isOpen: boolean;
  host: FloatingHost | null;
  /** Goes up whenever a recording was saved, so the library can reload. */
  savedCount: number;
  mode: RecordingMode;
  mic: boolean;
  background: CameraBackground;
  customImage: string | null;
  /** Tabs, windows and screens picked for the next recording. */
  sources: MediaStream[];
  /** The camera with its background, shown while choosing, as it will be recorded. */
  preview: MediaStream | null;
  /** The preview is on unless switched off (or the camera couldn't be opened). */
  previewOn: boolean;
  /** Only with "granted" does the preview start by itself. */
  cameraAccess: CameraAccess;
  starting: boolean;
  /** The camera takes long to start: most likely the browser's question is waiting somewhere. */
  slowStart: boolean;
  phase: Phase;
  count: number;
  clock: { startedAt: number; pausedFor: number; pausedAt: number };
  now: number;
  level: number;
  /** A whole screen is being recorded: the controls stay small unless opened up. */
  wholeScreen: boolean;
  expanded: boolean;
  result: Take | null;
  title: string;
  uploadPct: number | null;
  upload: { uploadUrl: string } | null;
  error: string | null;
  saved: boolean;
  armed: MarkTool | null;
  color: string;
  fade: boolean;
  marks: Mark[];
}

/** Each change to the recorder's state; a group of changes made together is one event. */
export type RecorderEvent =
  | { type: "open" }
  | { type: "host"; host: FloatingHost }
  | { type: "hostGone" }
  | { type: "close" }
  | { type: "reset" }
  | { type: "storedBackground"; background: CameraBackground; customImage: string | null }
  | { type: "mode"; value: RecordingMode }
  | { type: "mic"; value: boolean }
  | { type: "background"; value: CameraBackground }
  | { type: "customImage"; value: string }
  | { type: "sources"; list: MediaStream[] }
  | { type: "sourceGone"; stream: MediaStream }
  | { type: "togglePreview" }
  | { type: "cameraAccess"; value: CameraAccess }
  | { type: "previewStarting" }
  | { type: "previewShown"; stream: MediaStream }
  | { type: "previewReleased" }
  | { type: "previewFailed"; error: string }
  | { type: "previewSettled" }
  | { type: "slowStart"; value: boolean }
  | { type: "recordClicked" }
  | { type: "preparing" }
  | { type: "prepareFailed"; error: string }
  | { type: "recorderReady"; wholeScreen: boolean }
  | { type: "countdown" }
  | { type: "countdownTick"; count: number }
  | { type: "countdownDone"; at: number }
  | { type: "meter"; level: number; now: number }
  | { type: "paused"; at: number }
  | { type: "resumed"; at: number }
  | { type: "expand" }
  | { type: "stopped"; result: Take; title: string }
  | { type: "title"; value: string }
  | { type: "uploadStarted" }
  | { type: "uploadTarget"; upload: { uploadUrl: string } }
  | { type: "uploadPct"; value: number | null }
  | { type: "uploaded" }
  | { type: "error"; value: string | null }
  | { type: "arm"; tool: MarkTool | null }
  | { type: "color"; value: string }
  | { type: "fade"; value: boolean }
  | { type: "marks"; update: (marks: Mark[]) => Mark[] };

/** The state of a recorder that was just made; `mode` depends on whether the browser can capture a screen. */
export function initialState(mode: RecordingMode): RecorderState {
  return {
    isOpen: false,
    host: null,
    savedCount: 0,
    mode,
    mic: true,
    background: { kind: "none" },
    customImage: null,
    sources: [],
    preview: null,
    previewOn: true,
    cameraAccess: null,
    starting: false,
    slowStart: false,
    phase: "choose",
    count: 3,
    clock: { startedAt: 0, pausedFor: 0, pausedAt: 0 },
    now: 0,
    level: 0,
    wholeScreen: false,
    expanded: false,
    result: null,
    title: "",
    uploadPct: null,
    upload: null,
    error: null,
    saved: false,
    armed: null,
    color: markColors[0],
    fade: false,
    marks: [],
  };
}

type Handlers = {
  [K in RecorderEvent["type"]]: (s: RecorderState, e: Extract<RecorderEvent, { type: K }>) => RecorderState;
};

/** Back to choosing: what a discard, a close or a closed controls window leaves. */
const resetFields = (): Partial<RecorderState> => ({
  sources: [],
  wholeScreen: false,
  armed: null,
  marks: [],
  result: null,
  upload: null,
  error: null,
  phase: "choose",
});

/** One small function per event: the fields it sets, nothing else. */
const on: Handlers = {
  open: (s) => ({ ...s, isOpen: true }),
  host: (s, e) => ({ ...s, host: e.host }),
  hostGone: (s) => ({ ...s, host: null }),
  close: (s) => ({ ...s, isOpen: false, host: null }),
  reset: (s) => ({ ...s, ...resetFields() }),
  storedBackground: (s, e) => ({ ...s, background: e.background, customImage: e.customImage }),
  mode: (s, e) => ({ ...s, mode: e.value }),
  mic: (s, e) => ({ ...s, mic: e.value }),
  background: (s, e) => ({ ...s, background: e.value }),
  customImage: (s, e) => ({ ...s, customImage: e.value }),
  sources: (s, e) => ({ ...s, sources: e.list }),
  sourceGone: (s, e) => ({ ...s, sources: s.sources.filter((x) => x !== e.stream) }),
  togglePreview: (s) => ({ ...s, previewOn: !s.previewOn }),
  cameraAccess: (s, e) => ({ ...s, cameraAccess: e.value }),
  previewStarting: (s) => ({ ...s, error: null, starting: true }),
  previewShown: (s, e) => ({ ...s, preview: e.stream, cameraAccess: "granted" }),
  previewReleased: (s) => ({ ...s, preview: null }),
  previewFailed: (s, e) => ({ ...s, previewOn: false, error: e.error }),
  previewSettled: (s) => ({ ...s, starting: false }),
  slowStart: (s, e) => ({ ...s, slowStart: e.value }),
  recordClicked: (s) => ({ ...s, error: null, saved: false }),
  preparing: (s) => ({ ...s, phase: "preparing" }),
  prepareFailed: (s, e) => ({ ...s, phase: "choose", error: e.error }),
  recorderReady: (s, e) => ({ ...s, wholeScreen: e.wholeScreen, sources: [] }),
  countdown: (s) => ({ ...s, phase: "countdown", count: 3 }),
  // Ticks and the end count only while the countdown is on screen: a discarded take stays discarded.
  countdownTick: (s, e) => (s.phase === "countdown" ? { ...s, count: e.count } : s),
  countdownDone: (s, e) =>
    s.phase === "countdown"
      ? {
          ...s,
          count: 0,
          expanded: false,
          clock: { startedAt: e.at, pausedFor: 0, pausedAt: 0 },
          now: e.at,
          phase: "recording",
        }
      : s,
  meter: (s, e) => ({ ...s, level: e.level, now: e.now }),
  paused: (s, e) => ({ ...s, clock: { ...s.clock, pausedAt: e.at } }),
  resumed: (s, e) => ({
    ...s,
    clock: { ...s.clock, pausedFor: s.clock.pausedFor + e.at - s.clock.pausedAt, pausedAt: 0 },
  }),
  expand: (s) => ({ ...s, expanded: true }),
  stopped: (s, e) => ({
    ...s,
    armed: null,
    marks: [],
    result: e.result,
    title: e.title,
    upload: null,
    phase: "review",
  }),
  title: (s, e) => ({ ...s, title: e.value }),
  uploadStarted: (s) => ({ ...s, error: null, uploadPct: 0 }),
  uploadTarget: (s, e) => ({ ...s, upload: e.upload }),
  uploadPct: (s, e) => ({ ...s, uploadPct: e.value }),
  uploaded: (s) => ({ ...s, savedCount: s.savedCount + 1, result: null, upload: null, phase: "choose", saved: true }),
  error: (s, e) => ({ ...s, error: e.value }),
  arm: (s, e) => ({ ...s, armed: e.tool }),
  color: (s, e) => ({ ...s, color: e.value }),
  fade: (s, e) => ({ ...s, fade: e.value }),
  marks: (s, e) => ({ ...s, marks: e.update(s.marks) }),
};

/** Whether two states hold the same values, field by field (as React compares a state it is given). */
function sameFields(a: RecorderState, b: RecorderState): boolean {
  return (Object.keys(a) as (keyof RecorderState)[]).every((key) => Object.is(a[key], b[key]));
}

/** The state after `event`; the very same object when the event changes no field. */
export function reduce(state: RecorderState, event: RecorderEvent): RecorderState {
  const next = (on[event.type] as (s: RecorderState, e: RecorderEvent) => RecorderState)(state, event);
  return sameFields(state, next) ? state : next;
}

/** A mode that records a screen. */
export const isScreenMode = (mode: RecordingMode) => mode === "screen" || mode === "screenCamera";

/** A mode that records the camera. */
export const isCameraMode = (mode: RecordingMode) => mode === "camera" || mode === "screenCamera";

/** What the panels show besides the state itself, worked out from it. */
export interface RecorderView {
  /** A recording runs or waits for review: leaving or closing asks first. */
  busy: boolean;
  paused: boolean;
  /** Milliseconds recorded, without pauses (0 outside a recording). */
  elapsed: number;
  screenMode: boolean;
  cameraMode: boolean;
  /** Marks can be drawn over the page. */
  marking: boolean;
  /** The controls shrink to a pill while a whole screen is recorded. */
  compact: boolean;
  /** The controls show as a side panel in this tab, as no window of their own opened. */
  inline: boolean;
}

/** The derived values for one state. Elapsed time comes from timestamps, so it stays right when timers slow down. */
export function viewOf(s: RecorderState): RecorderView {
  const paused = s.clock.pausedAt > 0;
  const screenMode = isScreenMode(s.mode);
  const recording = s.phase === "recording";
  return {
    busy: recording || s.phase === "countdown" || s.phase === "review",
    paused,
    elapsed: recording ? (paused ? s.clock.pausedAt : s.now) - s.clock.startedAt - s.clock.pausedFor : 0,
    screenMode,
    cameraMode: isCameraMode(s.mode),
    marking: s.isOpen && screenMode && (s.phase === "countdown" || recording),
    compact: recording && s.wholeScreen && !s.expanded,
    inline: s.isOpen && !s.host,
  };
}

/** Whether the camera preview is wanted: while choosing a camera recording with the preview on. */
export const wantsPreview = (s: RecorderState) =>
  s.isOpen && isCameraMode(s.mode) && s.phase === "choose" && s.previewOn;
