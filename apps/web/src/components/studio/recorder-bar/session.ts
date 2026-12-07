/**
 * One recorder's state and the things it holds open (recorder, sound mixer, camera preview, picked sources), as a
 * store React reads with useSyncExternalStore. Most window handlers and timers read the current state here.
 */

import { canRecordScreen, type RecordingMode, type StudioRecorder } from "@/lib/studio-recorder";
import type { Mark } from "../annotation-overlay";
import { initialState, reduce, viewOf, type RecorderEvent, type RecorderState } from "./machine";

/** The camera behind the preview, the mode it was opened for, and how to end its background effect. */
interface PreviewCamera {
  camera: MediaStream;
  mode: RecordingMode;
  stop: () => void;
}

/**
 * The recorder of one provider. Making one has no side effects (React may make two and keep one); it opens
 * devices only when its actions ask.
 */
export class RecorderSession {
  /** The current state; replaced, never changed in place. */
  state: RecorderState;
  recorder: StudioRecorder | null = null;
  /** The sound mixer, started by the click that opens the recorder (in this tab, so the browser lets it run). */
  mixer: AudioContext | null = null;
  preview: PreviewCamera | null = null;
  /** What a recording of this tab shows: everything but the side panel (see cropTo). */
  crop: HTMLDivElement | null = null;
  /** Goes up with every start and stop of the preview, so a start that is overtaken gives up. */
  previewRun = 0;
  /** The 3-2-1 countdown's timer while it runs. */
  countdown: ReturnType<typeof setInterval> | null = null;
  private readonly listeners = new Set<() => void>();

  constructor() {
    // Screen demos are the usual case; phones (no screen capture in the browser) start with the camera.
    this.state = initialState(canRecordScreen() ? "screen" : "camera");
  }

  /** For useSyncExternalStore: calls `listener` after every change. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** For useSyncExternalStore: the same object until the next change. */
  getSnapshot = () => this.state;

  /** Applies `event`; listeners hear of it only when a field changed. */
  send = (event: RecorderEvent) => {
    const next = reduce(this.state, event);
    if (next === this.state) return;
    this.state = next;
    for (const listener of this.listeners) listener();
  };

  /** The ref callback of the crop box element. */
  cropTo = (element: HTMLDivElement | null) => {
    this.crop = element;
  };

  /** The marks setter the annotation overlay gets: one function for the session's life. */
  setMarks = (update: (marks: Mark[]) => Mark[]) => this.send({ type: "marks", update });

  /** Ends a countdown that is still running, so its remaining ticks never arrive. */
  stopCountdown() {
    if (this.countdown !== null) clearInterval(this.countdown);
    this.countdown = null;
  }

  closeMixer() {
    void this.mixer?.close();
    this.mixer = null;
  }

  /** Ends the preview's background effect and its camera. */
  releasePreview() {
    const p = this.preview;
    this.preview = null;
    p?.stop();
    p?.camera.getTracks().forEach((track) => track.stop());
    this.send({ type: "previewReleased" });
  }

  /** Switches the preview off, giving up a start that is still on its way. */
  stopPreview() {
    this.previewRun++;
    this.releasePreview();
    this.send({ type: "previewSettled" });
  }

  /** Back to choosing: the countdown, the recorder and every picked source are released. */
  reset = () => {
    this.stopCountdown();
    this.recorder?.close();
    this.recorder = null;
    for (const x of this.state.sources) x.getTracks().forEach((t) => t.stop());
    this.send({ type: "reset" });
  };

  /** The controls window was closed: a recording in progress keeps going, with the controls in the side panel. */
  hostClosed() {
    const busy = viewOf(this.state).busy;
    this.send({ type: "hostGone" });
    if (busy) return;
    this.reset();
    this.send({ type: "close" });
    this.closeMixer();
  }
}
