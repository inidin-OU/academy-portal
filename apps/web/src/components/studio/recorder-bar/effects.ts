/**
 * The recorder's ties to the page, one hook per resource: the side panel's room, leaving the page, the camera
 * permission, the preview, the clock, the mark shortcuts and the controls window. The provider calls them in order.
 */

import { useEffect, useEffectEvent, type RefObject } from "react";
import { loadBackground, loadCustomImage } from "@/lib/camera-background";
import type { FloatingHost } from "@/lib/floating-window";
import type { MarkTool, RecordingMode } from "@/lib/studio-recorder";
import { PILL, SHORTCUTS, SIDEBAR, WINDOW } from "./common";
import { viewOf, type CameraAccess, type Phase, type Take } from "./machine";
import type { RecorderSession } from "./session";

/** Shows `stream` in `video`, when the element is there. */
function showStream(video: HTMLVideoElement | null, stream: MediaStream | null) {
  if (video) video.srcObject = stream;
}

/** The side panel takes room on the right; the crop box (what a recording of this tab shows) ends there. */
export function useSidePanel(inline: boolean) {
  useEffect(() => {
    document.body.style.paddingRight = inline ? `${SIDEBAR}px` : "";
    return () => {
      document.body.style.paddingRight = "";
    };
  }, [inline]);
}

/** Leaving the page would lose a running or unsaved recording; the controls window goes with it. */
export function useLeaveGuard(session: RecorderSession, host: FloatingHost | null) {
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => viewOf(session.state).busy && e.preventDefault();
    const gone = () => host?.window.close();
    window.addEventListener("beforeunload", warn);
    window.addEventListener("pagehide", gone);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("pagehide", gone);
    };
  }, [session, host]);
}

/** Releases the recorder's devices when the provider goes. */
export function useRecorderRelease(session: RecorderSession) {
  useEffect(
    () => () => {
      session.stopCountdown();
      session.recorder?.close();
    },
    [session],
  );
}

/** The background chosen last time: this session's, or remembered on this device (ADR 0314). */
export function useStoredBackground(session: RecorderSession) {
  useEffect(() => {
    session.send({ type: "storedBackground", background: loadBackground(), customImage: loadCustomImage() });
  }, [session]);
}

/** Switches the preview off when the provider goes. */
export function usePreviewRelease(session: RecorderSession) {
  useEffect(() => () => session.stopPreview(), [session]);
}

/** While the preview is wanted, follows whether the browser lets the Academy use the camera. */
export function useCameraAccess(session: RecorderSession, wantPreview: boolean) {
  useEffect(() => {
    if (!wantPreview) return;
    let live = true;
    let status: PermissionStatus | null = null;
    const read = () =>
      live &&
      session.send({
        type: "cameraAccess",
        value: status?.state === "granted" || status?.state === "denied" ? status.state : "prompt",
      });
    navigator.permissions?.query({ name: "camera" as PermissionName }).then(
      (s) => {
        status = s;
        read();
        s.addEventListener("change", read);
      },
      // Browsers that can't tell (Firefox): the button asks.
      () => live && session.send({ type: "cameraAccess", value: "prompt" }),
    );
    return () => {
      live = false;
      status?.removeEventListener("change", read);
    };
  }, [session, wantPreview]);
}

/** What decides whether the preview starts by itself. */
interface AutoPreview {
  wantPreview: boolean;
  mode: RecordingMode;
  cameraAccess: CameraAccess;
  /** Starts the preview with the current mode and background. */
  showPreview: () => Promise<void>;
}

/**
 * While choosing a camera recording, the preview runs by itself once the camera is allowed (no
 * question from the browser then); before that, it waits for a click on "Turn on camera". It restarts
 * only when the wish, the mode or the camera access change.
 */
export function useAutoPreview(
  session: RecorderSession,
  { wantPreview, mode, cameraAccess, showPreview }: AutoPreview,
) {
  const show = useEffectEvent(() => void showPreview());
  useEffect(() => {
    if (!wantPreview) session.stopPreview();
    else if (cameraAccess === "granted" && session.preview?.mode !== mode) show();
  }, [session, wantPreview, mode, cameraAccess]);
}

/** After four seconds of starting, the panel says the browser's question may be waiting somewhere. */
export function useSlowStart(session: RecorderSession, starting: boolean) {
  useEffect(() => {
    session.send({ type: "slowStart", value: false });
    if (!starting) return;
    const id = setTimeout(() => session.send({ type: "slowStart", value: true }), 4000);
    return () => clearTimeout(id);
  }, [session, starting]);
}

/** What the preview video shows, and when it is set again (its element comes and goes with these). */
interface PreviewSink {
  video: RefObject<HTMLVideoElement | null>;
  preview: MediaStream | null;
  host: FloatingHost | null;
  cameraMode: boolean;
  phase: Phase;
}

/** Puts the camera preview into its video element. */
export function usePreviewSink({ video, preview, host, cameraMode, phase }: PreviewSink) {
  useEffect(() => {
    showStream(video.current, preview);
  }, [video, preview, host, cameraMode, phase]);
}

/** Frees the blob address of a recording once it is no longer shown. */
export function useResultUrl(result: Take | null) {
  useEffect(
    () => () => {
      if (result) URL.revokeObjectURL(result.url);
    },
    [result],
  );
}

/** What the live video of a camera recording shows, and when it is set again. */
interface LiveSink {
  video: RefObject<HTMLVideoElement | null>;
  session: RecorderSession;
  phase: Phase;
  isOpen: boolean;
  host: FloatingHost | null;
}

/** Puts what is being recorded into the live video element. */
export function useLiveSink({ video, session, phase, isOpen, host }: LiveSink) {
  useEffect(() => {
    showStream(video.current, session.recorder?.preview ?? null);
  }, [video, session, phase, isOpen, host]);
}

/** Shrinks the controls window to a pill while a whole screen is recorded, and back. */
export function useWindowSize(host: FloatingHost | null, compact: boolean) {
  useEffect(() => {
    if (!host) return;
    const size = compact ? PILL : WINDOW;
    try {
      host.window.resizeTo(size.width, size.height);
    } catch {
      // Some browsers only allow this right after a click; the layout works at any size.
    }
  }, [compact, host]);
}

/** Clock and level meter, ten times a second while counting down or recording. */
export function useMeter(session: RecorderSession, phase: Phase) {
  useEffect(() => {
    if (phase !== "recording" && phase !== "countdown") return;
    const id = setInterval(() => {
      session.send({ type: "meter", level: session.recorder?.level() ?? 0, now: Date.now() });
    }, 100);
    return () => clearInterval(id);
  }, [session, phase]);
}

/** Whether marks can be drawn, the tool in hand and the controls window, for the shortcuts. */
interface MarkKeys {
  marking: boolean;
  armed: MarkTool | null;
  host: FloatingHost | null;
}

/** Shortcuts for marks, in this tab and in the controls window: Alt+1..4 pick a tool, Alt+0 clears, Escape puts it down. */
export function useMarkShortcuts(session: RecorderSession, { marking, armed, host }: MarkKeys) {
  useEffect(() => {
    if (!marking) return;
    const onKey = (e: KeyboardEvent) => {
      const tool = SHORTCUTS[e.key];
      if (e.altKey && tool) session.send({ type: "arm", tool });
      else if (e.altKey && e.key === "0") session.setMarks(() => []);
      else if (e.key === "Escape" && armed) session.send({ type: "arm", tool: null });
      else return;
      e.preventDefault();
    };
    const targets = [window, ...(host ? [host.window] : [])];
    for (const w of targets) w.addEventListener("keydown", onKey);
    return () => {
      for (const w of targets) w.removeEventListener("keydown", onKey);
    };
  }, [session, marking, armed, host]);
}

/** The controls window was closed: see RecorderSession.hostClosed. */
export function useHostClosed(session: RecorderSession, host: FloatingHost | null) {
  useEffect(() => {
    if (!host) return;
    const closed = () => session.hostClosed();
    host.window.addEventListener("pagehide", closed);
    return () => host.window.removeEventListener("pagehide", closed);
  }, [session, host]);
}
