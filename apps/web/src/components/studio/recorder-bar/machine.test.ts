/**
 * The recorder's reducer, event by event and phase by phase: each event sets exactly the fields that the group of
 * state updates it stands for sets, whatever the phase, and nothing else.
 */

import { describe, expect, it } from "vitest";
import type { FloatingHost } from "@/lib/floating-window";
import type { Mark } from "../annotation-overlay";
import {
  initialState,
  reduce,
  viewOf,
  wantsPreview,
  type Phase,
  type RecorderEvent,
  type RecorderState,
} from "./machine";

const stream = (id: string) => ({ id }) as unknown as MediaStream;
const host = { kind: "popup", window: {}, container: {} } as unknown as FloatingHost;
const mark = (id: number) => ({ id }) as unknown as Mark;
const take = { blob: { type: "video/webm" } as Blob, url: "blob:take" };

/** A state with every field away from its start value, in `phase`. */
function busyState(phase: Phase): RecorderState {
  return {
    ...initialState("screenCamera"),
    isOpen: true,
    host,
    savedCount: 2,
    mic: false,
    background: { kind: "blur" } as RecorderState["background"],
    customImage: "data:image/png;base64,AA",
    sources: [stream("a"), stream("b")],
    preview: stream("p"),
    cameraAccess: "prompt",
    starting: true,
    slowStart: true,
    phase,
    count: 2,
    clock: { startedAt: 1000, pausedFor: 200, pausedAt: 0 },
    now: 5000,
    level: 0.5,
    wholeScreen: true,
    expanded: true,
    result: phase === "review" ? take : null,
    title: "My take",
    uploadPct: 0.4,
    upload: { uploadUrl: "/u/1" },
    error: "old error",
    saved: true,
    armed: "pen",
    color: "#3b82f6",
    fade: true,
    marks: [mark(1), mark(2)],
  };
}

const PHASES: Phase[] = ["choose", "preparing", "countdown", "recording", "review"];

/** What each event changes, read from the state updates it stands for in the component. */
const CASES: [string, RecorderEvent, (s: RecorderState) => Partial<RecorderState>][] = [
  ["open: setOpen(true)", { type: "open" }, () => ({ isOpen: true })],
  ["window opened: setHost(opened)", { type: "host", host }, () => ({ host })],
  ["window closed: setHost(null)", { type: "hostGone" }, () => ({ host: null })],
  ["close: setOpen(false), setHost(null)", { type: "close" }, () => ({ isOpen: false, host: null })],
  [
    "reset: sources, wholeScreen, armed, marks, result, upload, error, phase",
    { type: "reset" },
    () => ({
      sources: [],
      wholeScreen: false,
      armed: null,
      marks: [],
      result: null,
      upload: null,
      error: null,
      phase: "choose",
    }),
  ],
  [
    "stored background: setBackground, setCustomImage",
    { type: "storedBackground", background: { kind: "none" }, customImage: null },
    () => ({ background: { kind: "none" }, customImage: null }),
  ],
  ["mode radio: setMode", { type: "mode", value: "audio" }, () => ({ mode: "audio" })],
  ["mic box: setMic", { type: "mic", value: true }, () => ({ mic: true })],
  [
    "chooseBackground: setBackground",
    { type: "background", value: { kind: "none" } },
    () => ({ background: { kind: "none" } }),
  ],
  ["pickBackgroundImage: setCustomImage", { type: "customImage", value: "data:x" }, () => ({ customImage: "data:x" })],
  ["addSource: setSources(next)", { type: "sources", list: [stream("c")] }, () => ({ sources: [stream("c")] })],
  ["preview switch: setPreviewOn(on => !on)", { type: "togglePreview" }, (s) => ({ previewOn: !s.previewOn })],
  ["permission: setCameraAccess", { type: "cameraAccess", value: "denied" }, () => ({ cameraAccess: "denied" })],
  [
    "showPreview start: setError(null), setStarting(true)",
    { type: "previewStarting" },
    () => ({ error: null, starting: true }),
  ],
  [
    "showPreview shown: setPreview, setCameraAccess('granted')",
    { type: "previewShown", stream: stream("q") },
    () => ({ preview: stream("q"), cameraAccess: "granted" }),
  ],
  ["releasePreview: setPreview(null)", { type: "previewReleased" }, () => ({ preview: null })],
  [
    "showPreview failed: setPreviewOn(false), setError",
    { type: "previewFailed", error: "no camera" },
    () => ({ previewOn: false, error: "no camera" }),
  ],
  ["stopPreview / showPreview end: setStarting(false)", { type: "previewSettled" }, () => ({ starting: false })],
  ["slow start effect: setSlowStart", { type: "slowStart", value: false }, () => ({ slowStart: false })],
  ["recordNow: setError(null), setSaved(false)", { type: "recordClicked" }, () => ({ error: null, saved: false })],
  ["recordNow: setPhase('preparing')", { type: "preparing" }, () => ({ phase: "preparing" })],
  [
    "recordNow failed: setPhase('choose'), setError",
    { type: "prepareFailed", error: "denied" },
    () => ({ phase: "choose", error: "denied" }),
  ],
  [
    "recordNow ready: setWholeScreen, setSources([])",
    { type: "recorderReady", wholeScreen: false },
    () => ({ wholeScreen: false, sources: [] }),
  ],
  ["start: setPhase('countdown'), setCount(3)", { type: "countdown" }, () => ({ phase: "countdown", count: 3 })],
  [
    "countdown tick: setCount(n), only while counting down",
    { type: "countdownTick", count: 1 },
    (s) => (s.phase === "countdown" ? { count: 1 } : {}),
  ],
  [
    "countdown end: setCount(0), setExpanded(false), setClock, setNow, setPhase('recording'), only while counting down",
    { type: "countdownDone", at: 9000 },
    (s) =>
      s.phase !== "countdown"
        ? {}
        : {
            count: 0,
            expanded: false,
            clock: { startedAt: 9000, pausedFor: 0, pausedAt: 0 },
            now: 9000,
            phase: "recording",
          },
  ],
  ["meter: setLevel, setNow", { type: "meter", level: 0.25, now: 6000 }, () => ({ level: 0.25, now: 6000 })],
  [
    "pause: setClock(c => ({ ...c, pausedAt: at }))",
    { type: "paused", at: 7000 },
    (s) => ({ clock: { ...s.clock, pausedAt: 7000 } }),
  ],
  [
    "resume: setClock(c => ({ ...c, pausedFor: c.pausedFor + at - c.pausedAt, pausedAt: 0 }))",
    { type: "resumed", at: 7000 },
    (s) => ({ clock: { ...s.clock, pausedFor: s.clock.pausedFor + 7000 - s.clock.pausedAt, pausedAt: 0 } }),
  ],
  ["More: setExpanded(true)", { type: "expand" }, () => ({ expanded: true })],
  [
    "stop: setArmed(null), setMarksState([]), setResult, setTitle, setUpload(null), setPhase('review')",
    { type: "stopped", result: take, title: "Recording" },
    () => ({ armed: null, marks: [], result: take, title: "Recording", upload: null, phase: "review" }),
  ],
  ["title field: setTitle", { type: "title", value: "New" }, () => ({ title: "New" })],
  ["save start: setError(null), setUploadPct(0)", { type: "uploadStarted" }, () => ({ error: null, uploadPct: 0 })],
  [
    "save target: setUpload(target)",
    { type: "uploadTarget", upload: { uploadUrl: "/u/2" } },
    () => ({ upload: { uploadUrl: "/u/2" } }),
  ],
  ["save progress: setUploadPct", { type: "uploadPct", value: 0.75 }, () => ({ uploadPct: 0.75 })],
  [
    "saved: setSavedCount(n => n + 1), setResult(null), setUpload(null), setPhase('choose'), setSaved(true)",
    { type: "uploaded" },
    (s) => ({ savedCount: s.savedCount + 1, result: null, upload: null, phase: "choose", saved: true }),
  ],
  ["setError", { type: "error", value: "Upload failed" }, () => ({ error: "Upload failed" })],
  ["mark tool: setArmed", { type: "arm", tool: "rect" }, () => ({ armed: "rect" })],
  ["colour: setColor", { type: "color", value: "#ef4444" }, () => ({ color: "#ef4444" })],
  ["fade box: setFade", { type: "fade", value: false }, () => ({ fade: false })],
  [
    "undo: setMarksState(m => m.slice(0, -1))",
    { type: "marks", update: (m) => m.slice(0, -1) },
    (s) => ({ marks: s.marks.slice(0, -1) }),
  ],
];

describe("reduce", () => {
  for (const phase of PHASES)
    describe(`from ${phase}`, () => {
      it.each(CASES)("%s", (_name, event, patch) => {
        const before = busyState(phase);
        const copy = structuredClone({ ...before, host: null, result: null, sources: [], preview: null });
        const after = reduce(before, event);
        expect(after).toEqual({ ...before, ...patch(before) });
        // The state it started from is left as it was.
        expect({ ...before, host: null, result: null, sources: [], preview: null }).toEqual(copy);
      });
    });

  it("returns the very same state when an event changes no field", () => {
    const s = busyState("recording");
    expect(reduce(s, { type: "open" })).toBe(s);
    expect(reduce(s, { type: "mode", value: s.mode })).toBe(s);
    expect(reduce(s, { type: "marks", update: (m) => m })).toBe(s);
    expect(reduce(s, { type: "expand" })).toBe(s);
  });

  it("drops an ended source from the list, keeping the others", () => {
    const [a, b] = [stream("a"), stream("b")];
    const s = { ...initialState("screen"), sources: [a, b] };
    expect(reduce(s, { type: "sourceGone", stream: a }).sources).toEqual([b]);
    // filter() always gives a new list, even when nothing was dropped.
    expect(reduce(s, { type: "sourceGone", stream: stream("x") }).sources).toEqual([a, b]);
  });

  it("starts like a fresh useState: camera preview on, three to count, the first colour", () => {
    const s = initialState("camera");
    expect(s).toMatchObject({ isOpen: false, host: null, mode: "camera", mic: true, previewOn: true, phase: "choose" });
    expect(s).toMatchObject({ count: 3, color: "#ef4444", marks: [], sources: [], background: { kind: "none" } });
  });

  it("a discard during the countdown stays discarded: late ticks and the end change nothing", () => {
    let s = reduce(busyState("preparing"), { type: "countdown" });
    s = reduce(s, { type: "reset" });
    expect(s.phase).toBe("choose");
    const discarded = s;
    s = reduce(s, { type: "countdownTick", count: 2 });
    s = reduce(s, { type: "countdownTick", count: 1 });
    s = reduce(s, { type: "countdownDone", at: 4000 });
    expect(s).toBe(discarded);
    expect(s).toMatchObject({ phase: "choose", count: 3, clock: discarded.clock });
  });

  it("ticks and the end count only during the countdown", () => {
    for (const phase of PHASES.filter((p) => p !== "countdown")) {
      const s = busyState(phase);
      expect(reduce(s, { type: "countdownTick", count: 1 })).toBe(s);
      expect(reduce(s, { type: "countdownDone", at: 4000 })).toBe(s);
    }
  });
});

describe("viewOf", () => {
  it("counts the elapsed time without pauses, and none outside a recording", () => {
    const s = { ...busyState("recording"), now: 5000, clock: { startedAt: 1000, pausedFor: 200, pausedAt: 0 } };
    expect(viewOf(s).elapsed).toBe(3800);
    expect(viewOf({ ...s, clock: { ...s.clock, pausedAt: 3000 } })).toMatchObject({ paused: true, elapsed: 1800 });
    expect(viewOf({ ...s, phase: "countdown" }).elapsed).toBe(0);
  });

  it("is busy while counting down, recording or reviewing", () => {
    expect(PHASES.filter((phase) => viewOf(busyState(phase)).busy)).toEqual(["countdown", "recording", "review"]);
  });

  it("marks only while a screen mode counts down or records in an open recorder", () => {
    const s = busyState("recording");
    expect(viewOf(s).marking).toBe(true);
    expect(viewOf({ ...s, mode: "camera" }).marking).toBe(false);
    expect(viewOf({ ...s, isOpen: false }).marking).toBe(false);
    expect(viewOf({ ...s, phase: "review" }).marking).toBe(false);
  });

  it("shrinks to the pill only for a whole screen that is not opened up", () => {
    const s = { ...busyState("recording"), expanded: false };
    expect(viewOf(s).compact).toBe(true);
    expect(viewOf({ ...s, expanded: true }).compact).toBe(false);
    expect(viewOf({ ...s, wholeScreen: false }).compact).toBe(false);
    expect(viewOf({ ...s, phase: "countdown" }).compact).toBe(false);
  });

  it("draws the side panel only while open without a window", () => {
    const s = busyState("choose");
    expect(viewOf(s).inline).toBe(false);
    expect(viewOf({ ...s, host: null }).inline).toBe(true);
    expect(viewOf({ ...s, host: null, isOpen: false }).inline).toBe(false);
  });

  it("sorts the modes into screen and camera", () => {
    const of = (mode: RecorderState["mode"]) => viewOf({ ...initialState(mode) });
    expect(
      [of("camera"), of("audio"), of("screen"), of("screenCamera")].map((v) => [v.screenMode, v.cameraMode]),
    ).toEqual([
      [false, true],
      [false, false],
      [true, false],
      [true, true],
    ]);
  });
});

describe("wantsPreview", () => {
  it("wants the camera only while choosing a camera mode with the preview on", () => {
    const s = { ...busyState("choose"), previewOn: true };
    expect(wantsPreview(s)).toBe(true);
    expect(wantsPreview({ ...s, mode: "screen" })).toBe(false);
    expect(wantsPreview({ ...s, previewOn: false })).toBe(false);
    expect(wantsPreview({ ...s, phase: "preparing" })).toBe(false);
    expect(wantsPreview({ ...s, isOpen: false })).toBe(false);
  });
});
