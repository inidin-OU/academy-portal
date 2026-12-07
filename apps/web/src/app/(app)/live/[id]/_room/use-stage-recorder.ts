// The recorder of the live room: recording the stage in this browser (by hand or automatically),
// pausing it, and uploading the file when the session ends.
import { useEffect, useRef, useState } from "react";
import type { LiveSessionState } from "@academy/contracts";
import type { I18n } from "@/lib/i18n";
import { StageRecorder } from "@/lib/recorder";
import { askConfirm } from "@/components/dialogs";
import { autoRecordDue } from "./room-rules";
import type { RoomActions } from "./use-live-session";
import type { RecordingConsent } from "./use-recording-consent";

type Ref<T> = { current: T };

/** A recorder of the stage's pictures, taking in only who agreed and the content's owner. */
function startStageRecorder(recordableRef: Ref<Set<string>>, contentOwnerRef: Ref<string | null>) {
  const next = new StageRecorder(
    () =>
      Array.from(
        document.querySelectorAll<HTMLVideoElement | HTMLCanvasElement>("video[data-stage], canvas[data-stage]"),
      ),
    () => ({ users: recordableRef.current, contentOwner: contentOwnerRef.current }),
  );
  next.start();
  return next;
}

export function useStageRecorder({
  actions,
  state,
  entered,
  consent,
  t,
  setError,
  errorText,
  run,
}: {
  actions: RoomActions | null;
  state: LiveSessionState | null;
  entered: boolean;
  consent: Pick<
    RecordingConsent,
    "setConsentAsk" | "recordableRef" | "refreshRecordable" | "pendingStart" | "setPendingStart"
  >;
  t: I18n["t"];
  setError: (error: string | null) => void;
  errorText: (e: unknown) => string;
  run: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const { setConsentAsk, recordableRef, refreshRecordable, pendingStart, setPendingStart } = consent;
  const [recording, setRecording] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const recorderRef = useRef<StageRecorder | null>(null);
  // Whose content is on the stage (see setContentOwner): the recorder takes it in.
  const contentOwnerRef = useRef<string | null>(null);

  /**
   * Records in this browser; holding it keeps one file, uploaded when the session ends. Everyone is
   * told. The server says first whether it may run and whom it may take in (ADR 0309); I agree to
   * being recorded myself like everyone, before I start it.
   */
  async function toggleRecording() {
    const rec = recorderRef.current;
    if (rec?.recording) {
      rec.pause();
      setRecording(false);
      void actions?.recordingState(false).catch(() => {});
      return;
    }
    if (!actions || !state) return;
    if (state.recordingConsent.decision !== "agreed") {
      setConsentAsk("host");
      return;
    }
    let recordable: string[];
    try {
      ({ recordable } = await actions.recordingState(true));
    } catch (e) {
      setError(errorText(e));
      return;
    }
    recordableRef.current = new Set(recordable);
    if (rec?.active) rec.resume();
    else recorderRef.current = startStageRecorder(recordableRef, contentOwnerRef);
    setRecording(true);
    refreshRecordable();
  }

  useEffect(() => {
    if (!pendingStart || state?.recordingConsent.decision !== "agreed") return;
    setPendingStart(false);
    void toggleRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toggleRecording is a new function each render; the start fires once when my agreement arrives, using this render's state
  }, [pendingStart, state?.recordingConsent.decision]);

  // Planned as "automatically": recording starts once the host is in the live session.
  const autoRecord = autoRecordDue(state);
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoRecord || !entered || autoStarted.current || recorderRef.current) return;
    autoStarted.current = true;
    void toggleRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toggleRecording is a new function each render; the automatic start runs once (autoStarted) when the host is in, using this render's state
  }, [autoRecord, entered]);

  async function endSession() {
    if (!actions || !(await askConfirm(t("live.room.endSessionConfirm")))) return;
    const blob = recorderRef.current?.active ? await recorderRef.current.stop() : null;
    setRecording(false);
    await run(() => actions.end());
    if (blob && blob.size > 0) {
      setUploadPct(0);
      try {
        await actions.uploadRecording(blob, setUploadPct);
      } catch (e) {
        setError(`${t("live.room.uploadFailed")} ${errorText(e)}`);
      } finally {
        setUploadPct(null);
      }
    }
  }

  /** The recorder holds a recording, running or paused (while not recording, the button resumes it). */
  const recorderActive = () => Boolean(recorderRef.current?.active);
  /** Whose content the stage shows, set as the page renders it: the recorder takes them in. */
  const setContentOwner = (owner: string | null) => {
    contentOwnerRef.current = owner;
  };
  return { recording, uploadPct, setContentOwner, toggleRecording, endSession, recorderActive };
}
