// Being recorded is each person's own choice (ADR 0309): asking me, my answer, and for those leading
// the session, who agreed (the recorder only takes those in).
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { LiveSessionState, RecordingConsents } from "@academy/contracts";
import type { I18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";
import { consentDue } from "./room-rules";
import type { RoomActions } from "./use-live-session";

export function useRecordingConsent({
  actions,
  state,
  setState,
  lead,
  entered,
  live,
  i18n: { t, locale },
  setError,
  errorText,
}: {
  actions: RoomActions | null;
  state: LiveSessionState | null;
  setState: Dispatch<SetStateAction<LiveSessionState | null>>;
  lead: boolean;
  entered: boolean;
  live: boolean;
  i18n: Pick<I18n, "t" | "locale">;
  setError: (error: string | null) => void;
  errorText: (e: unknown) => string;
}) {
  // Being recorded is each person's own choice (ADR 0309): the question, and for the recorder, who agreed.
  const [consentAsk, setConsentAsk] = useState<null | "ask" | "host">(null);
  const [consentBusy, setConsentBusy] = useState(false);
  const consentDismissed = useRef(false);
  const recordableRef = useRef<Set<string>>(new Set());
  const [consentCounts, setConsentCounts] = useState<RecordingConsents | null>(null);
  // Agreeing as the host goes on to start the recording (see useStageRecorder).
  const [pendingStart, setPendingStart] = useState(false);

  /** For the recorder: who agreed to be recorded right now (only those leading the session get it). */
  function refreshRecordable() {
    if (!actions || !state || !lead) return;
    void actions.recordingConsents().then(
      (r) => {
        recordableRef.current = new Set(r.recordable);
        setConsentCounts(r);
      },
      // Unknown: nobody is taken in until it is known again.
      () => (recordableRef.current = new Set()),
    );
  }

  /** My answer to being recorded; agreeing as the host goes on to start the recording. */
  async function chooseRecording(agreed: boolean) {
    if (!actions) return;
    const startAfter = consentAsk === "host" && agreed;
    setConsentBusy(true);
    try {
      const { recordingConsent } = await actions.recordingConsent(agreed, locale);
      setState((s) => (s ? { ...s, recordingConsent } : s));
      setConsentAsk(null);
      consentDismissed.current = true;
      if (startAfter) setPendingStart(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setConsentBusy(false);
    }
  }

  async function withdrawRecording() {
    if (!(await askConfirm(t("live.recordingConsent.withdrawConfirm")))) return;
    await chooseRecording(false);
  }

  /** Closing the question (or "later"): it is not asked again by itself in this visit. */
  function dismissConsent() {
    consentDismissed.current = true;
    setConsentAsk(null);
  }

  // Recording runs or is about to: whoever it would take in and who hasn't chosen is asked (late joiners too).
  const askNow = consentDue(state, entered, live);
  useEffect(() => {
    if (askNow && !consentDismissed.current && !consentAsk) setConsentAsk("ask");
  }, [askNow, consentAsk]);
  // Those leading the session keep the recorder's list fresh.
  useEffect(() => {
    if (entered && live) refreshRecordable();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refreshRecordable is a new function each render; the list is fetched on entering, going live or gaining the lead, and consent events refresh it too
  }, [entered, live, lead]);

  return {
    consentAsk,
    setConsentAsk,
    consentBusy,
    consentCounts,
    recordableRef,
    refreshRecordable,
    chooseRecording,
    withdrawRecording,
    dismissConsent,
    pendingStart,
    setPendingStart,
  };
}

export type RecordingConsent = ReturnType<typeof useRecordingConsent>;
