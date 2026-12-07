"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { DICTATION_MAX_SECONDS, type MyDictationView } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { Card } from "@/components/ui";
import { api, ApiRequestError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { ensureVoiceNotice, vendorList, voiceNoticeLinks, voiceNoticeText } from "@/lib/privacy-choices";
import { listenUtterance, openMicrophone } from "@/lib/utterance";

/** Dictation: a pause this long after speaking ends it, nothing said for this long too; at most about two minutes. */
const DICTATION = { pauseMs: 2000, waitMs: 8000, maxMs: DICTATION_MAX_SECONDS * 1000, minSpeechMs: 300 };

/** Asked once per session: whether I can dictate, with whose speech recognition, and my choices. */
const views = new Map<string, Promise<MyDictationView | null>>();
const listeners = new Set<() => void>();

/**
 * Before the microphone sends anything (ADR 0292): the notice of who hears me, the first time for
 * these providers. False when I cancel. `anchor` puts the window in a floating window it sits in.
 */
export function voiceNoticeOk(
  token: string,
  view: MyDictationView,
  i18n: Parameters<typeof ensureVoiceNotice>[2],
  anchor?: Element | null,
): Promise<boolean> {
  const doc = anchor?.ownerDocument;
  const container = doc && typeof document !== "undefined" && doc !== document ? doc.body : undefined;
  return ensureVoiceNotice(token, { vendors: view.vendors, whose: view.whose }, i18n, (message, options) =>
    askConfirm(message, { ...options, container }),
  );
}

/** Asks again (after a setting changed, or minutes were used). */
export function refreshDictation(token: string) {
  views.delete(token);
  listeners.forEach((l) => l());
}

export function useDictation(): MyDictationView | null {
  const { session } = useAuth();
  const token = session?.token;
  const [view, setView] = useState<MyDictationView | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    const again = () => setRound((r) => r + 1);
    listeners.add(again);
    return () => void listeners.delete(again);
  }, []);
  useEffect(() => {
    if (!token) return;
    let live = true;
    let asked = views.get(token);
    if (!asked) {
      asked = api.myDictation(token).catch(() => null);
      views.set(token, asked);
    }
    void asked.then((v) => live && setView(v));
    return () => {
      live = false;
    };
  }, [token, round]);
  return view;
}

/** Text spoken after what is already in a field: with a space between. */
export const joinDictation = (current: string, said: string) =>
  current.trim() ? `${current.replace(/\s+$/, "")} ${said}` : said;

/** Why the microphone couldn't be opened, in words. */
export function microphoneError(err: unknown): MessageKey {
  const name = (err as DOMException)?.name;
  return name === "NotFoundError" || name === "OverconstrainedError" ? "voice.errors.noMic" : "voice.errors.denied";
}

/** A failed recognition, in words. */
export function voiceErrorKey(err: unknown): MessageKey {
  if (err instanceof ApiRequestError && err.code === "voice_minutes") return "voice.errors.minutes";
  if (err instanceof ApiRequestError && err.status === 429) return "voice.errors.limit";
  if (err instanceof ApiRequestError && err.code === "speech_not_connected") return "voice.errors.unavailable";
  // The organisation switched this AI function off (ADR 0291), e.g. while the page was open.
  if (err instanceof ApiRequestError && err.code === "ai_function_off") return "errors.ai_function_off";
  return "voice.errors.failed";
}

type State = { kind: "idle" } | { kind: "listening"; level: number } | { kind: "working" };

/**
 * The microphone beside an AI's input field (ADR 0193): a tap starts listening, a second tap (or a
 * pause after speaking) stops; what was said comes back as text into the field, or is sent at once
 * when the person chose so (ADR 0202) and the field can send. Nothing shows where the person can't dictate.
 */
export function MicButton({
  onText,
  onSend,
  language,
  disabled,
  className,
}: {
  onText: (text: string) => void;
  onSend?: (text: string) => void;
  language?: string;
  disabled?: boolean;
  className?: string;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const { session } = useAuth();
  const view = useDictation();
  const [state, setState] = useState<State>({ kind: "idle" });
  const [error, setError] = useState<string | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Stops listening when the field goes.
  useEffect(() => () => stopRef.current?.(), []);

  if (!view?.available || !session) return null;
  const token = session.token;
  const autoSend = view.autoSend;

  async function start() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) return setError(t("voice.errors.unsupported"));
    if (!view || !(await voiceNoticeOk(token, view, i18n, buttonRef.current))) return;
    let stream: MediaStream;
    try {
      stream = await openMicrophone();
    } catch (err) {
      return setError(t(microphoneError(err)));
    }
    const close = () => stream.getTracks().forEach((x) => x.stop());
    setState({ kind: "listening", level: 0 });
    const utterance = await listenUtterance(stream.getAudioTracks()[0]!, {
      ...DICTATION,
      onLevel: (level) => setState({ kind: "listening", level }),
    });
    if (!utterance) {
      close();
      setState({ kind: "idle" });
      return setError(t("voice.errors.unsupported"));
    }
    stopRef.current = utterance.stop;
    const audio = await utterance.done;
    stopRef.current = null;
    close();
    if (!audio) {
      setState({ kind: "idle" });
      return setError(t("voice.errors.nothingHeard"));
    }
    setState({ kind: "working" });
    try {
      const { text } = await api.dictate(token, audio, language);
      if (!text) setError(t("voice.errors.notUnderstood"));
      else if (onSend && autoSend) onSend(text);
      else onText(text);
    } catch (err) {
      setError(t(voiceErrorKey(err)));
    } finally {
      setState({ kind: "idle" });
    }
  }

  const listening = state.kind === "listening";
  const label = listening ? t("voice.stop") : state.kind === "working" ? t("voice.working") : t("voice.dictate");
  return (
    <span className={`relative inline-flex flex-col items-center ${className ?? ""}`}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (listening ? stopRef.current?.() : state.kind === "idle" && void start())}
        disabled={disabled || state.kind === "working"}
        aria-label={label}
        title={label}
        aria-pressed={listening}
        data-testid="mic-button"
        className={`relative inline-flex size-10 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50 ${
          listening
            ? "border-red-500 bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-300"
            : "border-slate-300 bg-white text-slate-600 hover:border-brand-500 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
        }`}
      >
        {listening && (
          <span
            aria-hidden
            className="absolute inset-0 rounded-full bg-red-400/30 transition-transform duration-100"
            style={{ transform: `scale(${1 + state.level * 0.45})` }}
          />
        )}
        {state.kind === "working" ? (
          <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className="relative size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {listening ? (
              <rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" />
            ) : (
              <>
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </>
            )}
          </svg>
        )}
      </button>
      {listening && (
        <span className="sr-only" role="status">
          {t("voice.listening")}
        </span>
      )}
      {error && (
        <span
          role="alert"
          className="absolute bottom-full right-0 z-10 mb-1 w-56 rounded-md bg-slate-900 px-2 py-1 text-xs text-white shadow dark:bg-slate-700"
        >
          {error}
          <button
            type="button"
            className="ml-1 text-slate-300 hover:text-white"
            aria-label={t("voice.dismiss")}
            onClick={() => setError(null)}
          >
            ✕
          </button>
        </span>
      )}
    </span>
  );
}

/** Account → Voice: whether I can dictate, my minutes for speaking with the AI today, and whether a dictation is sent at once. */
export function DictationCard() {
  const i18n = useI18n();
  const { t, number, locale } = i18n;
  const { session } = useAuth();
  const view = useDictation();
  const [busy, setBusy] = useState(false);
  /** Language courses (ADR 0204): whether my speaking tries are kept 30 days for me; null where there are none (platform sessions). */
  const [keep, setKeep] = useState<boolean | null>(null);
  const token = session?.token;
  useEffect(() => {
    if (token)
      void api.recordingSettings(token).then(
        (r) => setKeep(r.keep),
        () => setKeep(null),
      );
  }, [token]);
  if (!view || !token) return null;
  async function choose(autoSend: boolean) {
    setBusy(true);
    try {
      await api.saveDictationSettings(token!, autoSend);
      refreshDictation(token!);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="space-y-3" data-testid="dictation-card">
      <div>
        <h2 className="text-base font-semibold">{t("voice.settings.title")}</h2>
        <p className="text-sm text-slate-500">
          {view.available
            ? t("voice.settings.available")
            : t(
                view.reason === "ai_not_offered"
                  ? "voice.settings.aiNotOffered"
                  : view.whose === "platform"
                    ? "voice.settings.noRecognitionPlatform"
                    : "voice.settings.noRecognition",
              )}
        </p>
      </div>
      {view.available && view.vendors.length > 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-300" data-testid="voice-providers">
          {t("voice.notice.who", { providers: vendorList(i18n, view.vendors) })}{" "}
          <button
            type="button"
            className="font-medium text-brand-700 underline dark:text-brand-300"
            onClick={() =>
              void voiceNoticeLinks(token, { vendors: view.vendors, whose: view.whose }, i18n).then(({ links, note }) =>
                askConfirm(voiceNoticeText(i18n, { vendors: view.vendors, whose: view.whose }), {
                  title: t("voice.notice.title"),
                  confirm: t("voice.dismiss"),
                  links,
                  ...(note ? { note } : {}),
                }),
              )
            }
          >
            {t("voice.notice.showAgain")}
          </button>
        </p>
      )}
      {view.available && (
        <>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={view.autoSend}
              disabled={busy}
              onChange={(e) => void choose(e.target.checked)}
            />
            <span>
              {t("voice.settings.autoSend")}
              <span className="block text-xs text-slate-500">{t("voice.settings.autoSendHint")}</span>
            </span>
          </label>
          {keep !== null && (
            <label className="flex items-start gap-2 text-sm">
              {/* A consent in its own words (ADR 0293): off unless I agree, withdrawn here or under My account → Data. */}
              <input
                type="checkbox"
                className="mt-1"
                checked={keep}
                disabled={busy}
                onChange={(e) =>
                  void api.setRecordingSettings(token, e.target.checked, locale).then((r) => setKeep(r.keep))
                }
              />
              <span>{t("consents.texts.keep_recordings")}</span>
            </label>
          )}
          <p className="text-sm text-slate-600 dark:text-slate-300" data-testid="voice-minutes">
            {view.minutes.limit === null
              ? t("voice.settings.minutesUnlimited", { used: number(view.minutes.used) })
              : t("voice.settings.minutes", { used: number(view.minutes.used), limit: view.minutes.limit })}
          </p>
        </>
      )}
    </Card>
  );
}

/** A text field with the microphone beside it, for fields that don't send by themselves. */
export function WithDictation({
  onText,
  language,
  children,
}: {
  onText: (text: string) => void;
  language?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">{children}</div>
      <MicButton onText={onText} language={language} />
    </div>
  );
}
