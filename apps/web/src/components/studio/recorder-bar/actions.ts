/**
 * What the recorder's buttons do: open and close, pick sources, the camera preview, record, pause, stop and save.
 * Built for each render from that render's state, so a click acts on what the panel showed when it was clicked.
 */

import type { AuthResponse } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { api } from "@/lib/api";
import {
  BackgroundUnavailableError,
  pictureFromFile,
  saveBackground,
  saveCustomImage,
  withBackground,
  type CameraBackground,
} from "@/lib/camera-background";
import { openFloatingWindow } from "@/lib/floating-window";
import type { I18n } from "@/lib/i18n";
import { pickScreen, StudioRecorder, surfaceOf, type MarkTool, type RecordingMode } from "@/lib/studio-recorder";
import { extensionOf, WINDOW } from "./common";
import { viewOf, type RecorderState } from "./machine";
import type { RecorderSession } from "./session";

/** What the actions need from the provider besides the session: the texts and the signed-in person. */
export interface ActionDeps {
  t: I18n["t"];
  dateTime: I18n["dateTime"];
  locale: I18n["locale"];
  errorText: (err: unknown) => string;
  auth: AuthResponse | null;
}

/** One render's session, state and dependencies. */
interface Ctx {
  session: RecorderSession;
  state: RecorderState;
  deps: ActionDeps;
}

/** Opens the recorder (call from a click): in its own window where possible. */
async function open({ session, state, deps }: Ctx) {
  session.send({ type: "open" });
  session.mixer ??= new AudioContext();
  void session.mixer.resume();
  if (state.host) {
    state.host.window.focus();
    return;
  }
  const opened = await openFloatingWindow(WINDOW, deps.t("studio.recorder.title"));
  if (opened) session.send({ type: "host", host: opened });
}

/** Closes the recorder, asking first while a recording runs or waits for review. */
async function close({ session, state, deps }: Ctx) {
  const { host } = state;
  if (viewOf(state).busy && !(await askConfirm(deps.t("studio.recorder.closeConfirm"), { container: host?.container })))
    return;
  session.reset();
  session.send({ type: "close" });
  session.closeMixer();
  host?.window.close();
}

/** Adds a tab, window or screen to record, picked in the browser's dialog. */
async function addSource({ session, deps }: Ctx): Promise<MediaStream[] | null> {
  session.send({ type: "error", value: null });
  try {
    const stream = await pickScreen(session.crop);
    // A source stopped from the browser's own bar before recording disappears from the list.
    stream.getVideoTracks()[0]?.addEventListener("ended", () => {
      if (!session.recorder) session.send({ type: "sourceGone", stream });
    });
    const next = [...session.state.sources, stream];
    session.send({ type: "sources", list: next });
    return next;
  } catch (err) {
    if (!(err instanceof DOMException && err.name === "NotAllowedError"))
      session.send({ type: "error", value: deps.errorText(err) });
    return null;
  }
}

function removeSource({ session }: Ctx, stream: MediaStream) {
  stream.getTracks().forEach((t) => t.stop());
  session.send({ type: "sourceGone", stream });
}

/**
 * Asks for microphone and camera from the controls window, so the browser shows its question
 * there and not in the Academy tab behind it. The answer holds for the whole site, so the
 * recording (which runs in the main window) gets the devices without asking again. The test
 * stream is closed at once; nothing is recorded from the controls window.
 */
async function askPermissionHere({ mic, mode, host }: RecorderState) {
  const wantAudio = mic || mode === "audio";
  const wantVideo = mode === "camera" || mode === "screenCamera";
  if (!host || (!wantAudio && !wantVideo)) return;
  // The Academy tab when it is shown (the question appears at its address bar, in plain sight);
  // else the controls window (the browser then asks in a small window that may lie behind it).
  const asker = document.visibilityState === "visible" ? window : host.window;
  const needed = async (name: string) => {
    try {
      return (await asker.navigator.permissions.query({ name: name as PermissionName })).state !== "granted";
    } catch {
      return true; // Browsers that can't tell: ask.
    }
  };
  const audio = wantAudio && (await needed("microphone"));
  const video = wantVideo && (await needed("camera"));
  if (!audio && !video) return;
  const test = await asker.navigator.mediaDevices.getUserMedia({ audio, video });
  test.getTracks().forEach((t) => t.stop());
}

const backgroundError = ({ t, errorText }: ActionDeps, err: unknown) =>
  err instanceof BackgroundUnavailableError
    ? t("studio.recorder.background.unavailable")
    : err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "SecurityError")
      ? t("studio.recorder.denied")
      : errorText(err);

/** The camera for the preview in `mode`: the open one, or a new one (null when a newer start overtook this one). */
async function previewCamera(c: Ctx, run: number, opened: { stream: MediaStream | null }) {
  const { session, state } = c;
  if (session.preview && session.preview.mode !== state.mode) session.releasePreview();
  const camera = session.preview?.camera;
  session.preview?.stop();
  if (camera) return camera;
  await askPermissionHere(state);
  const stream = (opened.stream = await navigator.mediaDevices.getUserMedia({
    video: state.mode === "camera" ? { width: 1280, height: 720 } : { width: 640, height: 480 },
  }));
  if (run === session.previewRun) return stream;
  stream.getTracks().forEach((track) => track.stop());
  return null;
}

/** A preview that could not start: blocked by the browser, or switched off with the reason shown. */
function previewFailed({ session, deps }: Ctx, err: unknown) {
  session.releasePreview();
  if (err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "SecurityError"))
    session.send({ type: "cameraAccess", value: "denied" });
  else session.send({ type: "previewFailed", error: backgroundError(deps, err) });
}

/**
 * Shows the camera with the background `bg`, with the camera settings of the chosen mode (a
 * mode with other settings opens the camera anew; another background keeps it open).
 */
async function showPreview(c: Ctx, bg: CameraBackground = c.state.background) {
  const { session, state } = c;
  const run = ++session.previewRun;
  session.send({ type: "previewStarting" });
  const opened: { stream: MediaStream | null } = { stream: null };
  try {
    const camera = await previewCamera(c, run, opened);
    if (!camera) return;
    session.preview = { camera, mode: state.mode, stop: () => {} };
    const effect = await withBackground(camera, bg);
    // Switched off, closed or started again while the effect was loading.
    if (run !== session.previewRun || session.preview?.camera !== camera) return effect.stop();
    session.preview = { camera, mode: state.mode, stop: effect.stop };
    session.send({ type: "previewShown", stream: effect.stream });
  } catch (err) {
    if (run !== session.previewRun) return opened.stream?.getTracks().forEach((track) => track.stop());
    previewFailed(c, err);
  } finally {
    if (run === session.previewRun) session.send({ type: "previewSettled" });
  }
}

function chooseBackground(c: Ctx, bg: CameraBackground) {
  c.session.send({ type: "background", value: bg });
  saveBackground(bg);
  if (c.session.preview) void showPreview(c, bg);
}

async function pickBackgroundImage(c: Ctx, file: File) {
  try {
    const dataUrl = await pictureFromFile(file);
    c.session.send({ type: "customImage", value: dataUrl });
    saveCustomImage(dataUrl);
    chooseBackground(c, { kind: "image", dataUrl });
  } catch (err) {
    c.session.send({ type: "error", value: c.deps.errorText(err) });
  }
}

/** Counts 3-2-1 once a second, then starts the recorder and the clock. */
function startCountdown(session: RecorderSession) {
  session.stopCountdown();
  session.send({ type: "countdown" });
  let n = 3;
  // A discard or close ends it through session.reset(), so a discarded take never starts recording.
  session.countdown = setInterval(() => {
    n -= 1;
    if (n > 0) return session.send({ type: "countdownTick", count: n });
    session.stopCountdown();
    session.recorder?.start();
    session.send({ type: "countdownDone", at: Date.now() });
  }, 1000);
}

/**
 * One step from choosing to recording: picks what to record if nothing is picked yet, asks for
 * microphone and camera (the browser asks in the Academy tab, so the panel says so while it
 * waits), then counts down and records.
 */
async function recordNow(c: Ctx) {
  const { session, state, deps } = c;
  const { screenMode, cameraMode } = viewOf(state);
  session.send({ type: "recordClicked" });
  let screens = state.sources;
  if (screenMode && !screens.length) {
    const picked = await addSource(c);
    if (!picked) return;
    screens = picked;
  }
  session.stopPreview();
  session.send({ type: "preparing" });
  try {
    await askPermissionHere(state);
    const r = await StudioRecorder.open(state.mode, {
      mic: state.mic,
      screens: screenMode ? screens : undefined,
      audio: session.mixer ?? undefined,
      background: cameraMode ? state.background : undefined,
    });
    const wholeScreen = screenMode && screens.some((x) => surfaceOf(x).kind === "monitor");
    session.send({ type: "recorderReady", wholeScreen });
    r.onSourceEnded = () => void stop(c);
    session.recorder = r;
    startCountdown(session);
  } catch (err) {
    session.send({ type: "prepareFailed", error: backgroundError(deps, err) });
  }
}

function togglePause({ session, state }: Ctx) {
  const r = session.recorder;
  if (!r) return;
  const at = Date.now();
  if (viewOf(state).paused) {
    r.resume();
    session.send({ type: "resumed", at });
  } else {
    r.pause();
    session.send({ type: "paused", at });
  }
}

/** Ends the recording and shows it for review. */
async function stop({ session, deps }: Ctx) {
  const r = session.recorder;
  if (!r || r.state === "idle") return;
  const blob = await r.stop();
  r.close();
  session.recorder = null;
  const result = { blob, url: URL.createObjectURL(blob) };
  const title = deps.t("studio.recorder.defaultTitle", { date: deps.dateTime(new Date()) });
  session.send({ type: "stopped", result, title });
}

/** Uploads the recording; a failed upload keeps it here to try again (same upload address) or download. */
async function save({ session, state, deps }: Ctx) {
  const { auth, t, errorText } = deps;
  const { result, title } = state;
  if (!auth || !result) return;
  session.send({ type: "uploadStarted" });
  try {
    const contentType = result.blob.type || "video/webm";
    let target = state.upload;
    if (!target) {
      const created = await api.createVideo(auth.token, {
        filename: `${title.trim() || "recording"}.${extensionOf(contentType)}`,
        contentType,
        sizeBytes: result.blob.size,
        title: title.trim() || undefined,
        language: deps.locale,
      });
      target = { uploadUrl: created.uploadUrl };
      session.send({ type: "uploadTarget", upload: target });
    }
    const progress = (value: number) => session.send({ type: "uploadPct", value });
    await api.uploadVideoSource(auth.token, target.uploadUrl, result.blob, progress);
    session.send({ type: "uploaded" });
  } catch (err) {
    session.send({ type: "error", value: `${t("studio.recorder.uploadFailed")} ${errorText(err)}` });
  } finally {
    session.send({ type: "uploadPct", value: null });
  }
}

/** The recorder's actions for one render; `state` is what that render shows. */
export function recorderActions(session: RecorderSession, state: RecorderState, deps: ActionDeps) {
  const c: Ctx = { session, state, deps };
  const send = session.send;
  return {
    open: () => open(c),
    close: () => close(c),
    addSource: () => addSource(c),
    removeSource: (stream: MediaStream) => removeSource(c, stream),
    showPreview: () => showPreview(c),
    chooseBackground: (bg: CameraBackground) => chooseBackground(c, bg),
    pickBackgroundImage: (file: File) => pickBackgroundImage(c, file),
    recordNow: () => recordNow(c),
    togglePause: () => togglePause(c),
    stop: () => stop(c),
    reset: session.reset,
    save: () => save(c),
    setMode: (value: RecordingMode) => send({ type: "mode", value }),
    togglePreview: () => send({ type: "togglePreview" }),
    setMic: (value: boolean) => send({ type: "mic", value }),
    expand: () => send({ type: "expand" }),
    arm: (tool: MarkTool | null) => send({ type: "arm", tool }),
    setColor: (value: string) => send({ type: "color", value }),
    setFade: (value: boolean) => send({ type: "fade", value }),
    undoMark: () => session.setMarks((m) => m.slice(0, -1)),
    clearMarks: () => session.setMarks(() => []),
    setTitle: (value: string) => send({ type: "title", value }),
  };
}

/** The functions the panels call. */
export type RecorderActions = ReturnType<typeof recorderActions>;
