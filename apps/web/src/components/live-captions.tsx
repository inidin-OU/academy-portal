"use client";
// Live captions: hearing them, the lines over the stage, the transcript panel and the transcript after the session.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CAPTION_LANGUAGES,
  SPOKEN_LANGUAGES,
  type CaptionLanguage,
  type LiveCaptions,
  type SessionEvent,
  type Transcript,
  type TranscriptLine,
} from "@academy/contracts";
import { Button, ErrorText, Select } from "@/components/ui";
import { api, saveBlob } from "@/lib/api";
import { downsample, levelOf, SPEECH_LEVEL, tapTrack, wav, type MicTap } from "@/lib/audio-capture";
import { useI18n } from "@/lib/i18n";
import { recognisedBy, useSpeechRecognition } from "@/lib/speech-recognition";
import { useLiveErrorText } from "./live-actions";
import { PrivacyLinks } from "./privacy-links";
import { readChoice, removeChoice, writeChoice } from "@/lib/device-storage";
import { RememberOnDevice } from "./remember-on-device";

// ── Capture: my own speech, in pieces, while captions are on ────────────────

/** A pause this long ends a piece … */
const PAUSE_MS = 700;
/** … once it has this much speech; and no piece runs longer than MAX_MS. */
const MIN_SPEECH_MS = 600;
const MAX_MS = 12_000;
/** Kept from just before speech starts, so the first syllable isn't cut. */
const PRE_ROLL_MS = 300;

/**
 * While `enabled`, listens to my microphone (only the audio track of what I already send) and
 * hands each spoken piece, cut at pauses, as 16 kHz WAV to `send`. Nothing leaves while I'm silent.
 */
export function useCaptionCapture(stream: MediaStream | null, enabled: boolean, send: (audio: Blob) => Promise<void>) {
  const sendRef = useRef(send);
  sendRef.current = send;
  const track = stream?.getAudioTracks()[0] ?? null;
  useEffect(() => {
    if (!enabled || !track) return;
    let closed = false;
    let tap: MicTap | null = null;
    let rate = 48_000;
    let queue = Promise.resolve();
    const preRoll: Float32Array[] = [];
    let preRollLength = 0;
    let piece: Float32Array[] = [];
    let pieceMs = 0;
    let speechMs = 0;
    let quietMs = 0;

    const flush = () => {
      if (speechMs >= MIN_SPEECH_MS) {
        const audio = wav(downsample(piece, rate));
        // One at a time, in order.
        queue = queue.then(() => sendRef.current(audio).catch(() => {}));
      }
      piece = [];
      pieceMs = speechMs = quietMs = 0;
    };

    void tapTrack(track, (frame) => {
      const ms = (frame.length / rate) * 1000;
      const loud = levelOf(frame) > SPEECH_LEVEL;
      if (!piece.length && !loud) {
        preRoll.push(frame);
        preRollLength += ms;
        while (preRollLength > PRE_ROLL_MS && preRoll.length > 1)
          preRollLength -= (preRoll.shift()!.length / rate) * 1000;
        return;
      }
      if (!piece.length) {
        piece = preRoll.splice(0);
        pieceMs = preRollLength;
        preRollLength = 0;
      }
      piece.push(frame);
      pieceMs += ms;
      if (loud) {
        speechMs += ms;
        quietMs = 0;
      } else quietMs += ms;
      if ((quietMs >= PAUSE_MS && speechMs >= MIN_SPEECH_MS) || pieceMs >= MAX_MS) flush();
      else if (quietMs >= PAUSE_MS * 3) flush();
    }).then((t) => {
      if (closed) t?.close();
      else if (t) {
        tap = t;
        rate = t.rate;
      }
    });
    return () => {
      closed = true;
      if (piece.length) flush();
      tap?.close();
    };
  }, [enabled, track]);
}

// ── What everyone sees: lines, in my language ───────────────────────────────

const LANGUAGE_KEY = "academy.live.captionLanguage";
const SHOW_KEY = "academy.live.captionsShown";

/** The room's captions for me: the lines so far, each in the language I read them in. */
export function useLiveCaptions(token: string | undefined, sessionId: string, captions: LiveCaptions | undefined) {
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [translated, setTranslated] = useState<Map<string, string>>(new Map());
  const [language, setLanguageState] = useState<CaptionLanguage | null>(null);
  const [shown, setShownState] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const languageRef = useRef<CaptionLanguage | null>(null);
  languageRef.current = language;

  useEffect(() => {
    // For this session, on this device only when asked (lib/device-storage.ts, ADR 0314).
    const l = readChoice(LANGUAGE_KEY) as CaptionLanguage | null;
    if (l && (CAPTION_LANGUAGES as readonly string[]).includes(l)) setLanguageState(l);
    setShownState(readChoice(SHOW_KEY) !== "0");
  }, []);

  // The transcript so far (and again when my language changes, translated).
  const on = captions?.on ?? false;
  useEffect(() => {
    if (!token) return;
    let live = true;
    api
      .live(token, sessionId)
      .transcript(language ?? undefined)
      .then((t) => {
        if (!live) return;
        setLines((current) => {
          const known = new Set(t.lines.map((l) => l.id));
          return [...t.lines, ...current.filter((l) => !known.has(l.id))];
        });
        if (language) setTranslated(new Map(t.lines.map((l) => [l.id, l.text])));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [token, sessionId, language, on]);

  // The server translates into the languages people in the room read in.
  useEffect(() => {
    if (!token || !on) return;
    void api
      .live(token, sessionId)
      .captionLanguage(language)
      .catch((e) => setError(e));
  }, [token, sessionId, language, on]);

  const onEvent = useCallback((e: SessionEvent) => {
    if (e.kind === "caption") setLines((l) => (l.some((x) => x.id === e.line.id) ? l : [...l.slice(-999), e.line]));
    if (e.kind === "caption_translation" && e.language === languageRef.current)
      setTranslated((m) => new Map(m).set(e.id, e.text));
  }, []);

  const setLanguage = (l: CaptionLanguage | null) => {
    setError(null);
    setTranslated(new Map());
    setLanguageState(l);
    if (l) writeChoice(LANGUAGE_KEY, l);
    else removeChoice(LANGUAGE_KEY);
  };
  const setShown = (v: boolean) => {
    setShownState(v);
    writeChoice(SHOW_KEY, v ? "1" : "0");
  };
  const textOf = useCallback(
    (l: TranscriptLine) => (language ? (translated.get(l.id) ?? null) : l.text),
    [language, translated],
  );
  return { lines, language, setLanguage, shown, setShown, textOf, onEvent, error };
}

export type LiveCaptionsState = ReturnType<typeof useLiveCaptions>;

/** The last lines over the stage, like subtitles; they fade after a few seconds. */
export function CaptionOverlay({ captions }: { captions: LiveCaptionsState }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const recent = captions.lines.filter((l) => now - new Date(l.spokenAt).getTime() < 9000).slice(-2);
  if (!captions.shown || !recent.length) return null;
  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-16 z-10 flex flex-col items-center gap-1 px-6"
      aria-live="polite"
    >
      {recent.map((l) => {
        const text = captions.textOf(l);
        return (
          <p
            key={l.id}
            className="max-w-3xl rounded-lg bg-black/75 px-3 py-1.5 text-center text-base leading-snug text-white sm:text-lg"
          >
            <span className="mr-1.5 text-sm font-semibold text-teal-300">{l.speakerName}:</span>
            {text ?? <span className="opacity-60">…</span>}
          </p>
        );
      })}
    </div>
  );
}

/** "Deutsch", "English (UK)" … in the viewer's language. */
function useLanguageName() {
  const { locale } = useI18n();
  const names = useMemo(() => {
    try {
      return new Intl.DisplayNames([locale], { type: "language" });
    } catch {
      return null;
    }
  }, [locale]);
  return (code: string) => names?.of(code.toLowerCase().replace("_", "-")) ?? code;
}

/** The transcript as plain text: "[14:05] Name: what was said". */
export function transcriptText(t: Transcript, time: (iso: string) => string): string {
  const head = [t.session.title, t.session.startedAt ? time(t.session.startedAt) : "", ""];
  return [...head, ...t.lines.map((l) => `[${time(l.spokenAt)}] ${l.speakerName}: ${l.text}`)].join("\n") + "\n";
}

/** Downloads the transcript (in a language, when asked) as a text file. */
export function TranscriptDownload({
  token,
  sessionId,
  language,
  className,
}: {
  token: string;
  sessionId: string;
  language?: CaptionLanguage | null;
  className?: string;
}) {
  const { t, time } = useI18n();
  const errorText = useLiveErrorText();
  const [error, setError] = useState<string | null>(null);
  async function download() {
    setError(null);
    try {
      const tr = await api.live(token, sessionId).transcript(language ?? undefined);
      saveBlob(
        new Blob([transcriptText(tr, time)], { type: "text/plain;charset=utf-8" }),
        `${t("live.captions.fileName", { title: tr.session.title })}.txt`,
      );
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <div className={className}>
      <Button variant="secondary" onClick={() => void download()}>
        {t("live.captions.download")}
      </Button>
      <ErrorText error={error} />
    </div>
  );
}

/**
 * Side panel: the transcript so far, my caption language, captions on the stage on/off, and for
 * the host the switch for everyone with the spoken language.
 */
export function TranscriptPanel({
  token,
  sessionId,
  captions,
  state,
  lead,
  available,
  translation,
  onSwitch,
}: {
  token: string;
  sessionId: string;
  captions: LiveCaptionsState;
  state: LiveCaptions;
  lead: boolean;
  available: boolean;
  translation: boolean;
  onSwitch: (on: boolean, language: string) => Promise<void>;
}) {
  const { t, locale, time } = useI18n();
  const name = useLanguageName();
  /** Who turns what's said into text, for the notice (ADR 0318). */
  const recognition = useSpeechRecognition()?.live;
  const privacy = recognition
    ? t("live.captions.privacyBy", recognisedBy({ t, locale }, recognition))
    : t("live.captions.privacy");
  const errorText = useLiveErrorText();
  const [spoken, setSpoken] = useState<string>(spokenDefault(state, locale));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [captions.lines.length]);
  useEffect(() => {
    if (state.language) setSpoken(state.language);
  }, [state.language]);

  async function toggle(on: boolean) {
    setBusy(true);
    setError(null);
    try {
      await onSwitch(on, spoken);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col gap-3 p-3 text-sm">
      {lead && available && hostElement(t, { state, spoken, setSpoken, busy, error, name, toggle })}
      {!available && lead && <p className="text-xs text-[#5b6b84]">{t("live.captions.unavailable")}</p>}
      {(state.on || captions.lines.length > 0) && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-40 flex-1">
            <span className="text-xs font-medium text-[#5b6b84]">{t("live.captions.myLanguage")}</span>
            <Select
              value={captions.language ?? ""}
              disabled={!translation}
              onChange={(e) => captions.setLanguage((e.target.value || null) as CaptionLanguage | null)}
            >
              <option value="">{t("live.captions.asSpoken")}</option>
              {CAPTION_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {name(l)}
                </option>
              ))}
            </Select>
          </label>
          {state.on && (
            <label className="flex items-center gap-2 pb-2 text-xs">
              <input type="checkbox" checked={captions.shown} onChange={(e) => captions.setShown(e.target.checked)} />
              {t("live.captions.onStage")}
            </label>
          )}
          <RememberOnDevice group="captions" className="w-full text-xs text-[#5b6b84]" />
        </div>
      )}
      {!translation && (state.on || captions.lines.length > 0) && (
        <p className="text-xs text-[#5b6b84]">{t("live.captions.noTranslation")}</p>
      )}
      {captions.error ? <ErrorText error={errorText(captions.error)} /> : null}
      {state.on && (
        <div className="space-y-1 rounded-lg bg-teal-50 px-3 py-2 text-xs text-teal-800" data-testid="captions-privacy">
          <p>{privacy}</p>
          {state.keepDays !== undefined && <p>{t("live.captions.kept", { days: state.keepDays })}</p>}
          <PrivacyLinks purpose="captions" />
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {captions.lines.length === 0 && (
          <p className="text-[#5b6b84]">{state.on ? t("live.captions.waiting") : t("live.captions.none")}</p>
        )}
        {captions.lines.map((l) => (
          <p key={l.id}>
            <span className="mr-1 text-xs text-[#5b6b84] tabular-nums">{time(l.spokenAt)}</span>
            <span className="font-semibold">{l.speakerName}:</span>{" "}
            {captions.textOf(l) ?? <span className="text-[#5b6b84]">{l.text}</span>}
          </p>
        ))}
        <div ref={end} />
      </div>
      {captions.lines.length > 0 && (
        <TranscriptDownload token={token} sessionId={sessionId} language={captions.language} />
      )}
    </div>
  );
}

/** After the session: the whole transcript, to read or download (also translated). */
export function EndedTranscript({ token, sessionId }: { token: string; sessionId: string }) {
  const { t, time, date } = useI18n();
  const name = useLanguageName();
  const errorText = useLiveErrorText();
  const [language, setLanguage] = useState<CaptionLanguage | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
    api
      .live(token, sessionId)
      .transcript(language ?? undefined)
      .then(setTranscript, (e) => setError(errorText(e)));
  }, [token, sessionId, language, errorText]);
  if (!transcript) return error ? <ErrorText error={error} /> : null;
  if (!transcript.lines.length) return <p className="text-sm text-slate-500">{t("live.captions.noneAfter")}</p>;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-end gap-3">
        <label className="w-60">
          <span className="text-xs font-medium text-slate-500">{t("live.captions.myLanguage")}</span>
          <Select
            value={language ?? ""}
            onChange={(e) => setLanguage((e.target.value || null) as CaptionLanguage | null)}
          >
            <option value="">{t("live.captions.asSpoken")}</option>
            {CAPTION_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {name(l)}
              </option>
            ))}
          </Select>
        </label>
        <TranscriptDownload token={token} sessionId={sessionId} language={language} />
      </div>
      {transcript.deletesAt && (
        <p className="text-xs text-slate-500">
          {t("live.captions.deletesOn", {
            date: date(transcript.deletesAt, "long"),
          })}
        </p>
      )}
      <ErrorText error={error} />
      <div className="max-h-[60vh] space-y-2 overflow-y-auto">
        {transcript.lines.map((l) => (
          <p key={l.id}>
            <span className="mr-1 text-xs text-slate-500 tabular-nums">{time(l.spokenAt)}</span>
            <span className="font-semibold">{l.speakerName}:</span> {l.text}
          </p>
        ))}
      </div>
    </div>
  );
}

/** The spoken language to start with: the session's, else the one the interface's language starts with, else German. */
function spokenDefault(state: LiveCaptions, locale: string) {
  return state.language ?? (SPOKEN_LANGUAGES as readonly string[]).find((l) => locale.startsWith(l)) ?? "de";
}

/** What the host's caption controls need. */
interface HostOf {
  state: LiveCaptions;
  spoken: string;
  setSpoken: (language: string) => void;
  busy: boolean;
  error: string | null;
  name: (language: string) => string;
  toggle: (on: boolean) => Promise<void>;
}

/** The host's controls: the spoken language, captions on, off or in another language, and how long they are kept. */
function hostElement(
  t: ReturnType<typeof useI18n>["t"],
  { state, spoken, setSpoken, busy, error, name, toggle }: HostOf,
) {
  return (
    <div className="space-y-2 rounded-xl border border-[#e1e8f3] bg-[#f7f9fc] p-3">
      <label className="block">
        <span className="text-xs font-medium text-[#5b6b84]">{t("live.captions.spoken")}</span>
        <Select value={spoken} disabled={busy} onChange={(e) => setSpoken(e.target.value)}>
          {SPOKEN_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {name(l)}
            </option>
          ))}
        </Select>
      </label>
      <div className="flex flex-wrap gap-2">
        {state.on ? (
          <>
            {state.language !== spoken && (
              <Button variant="secondary" disabled={busy} onClick={() => void toggle(true)}>
                {t("live.captions.changeLanguage")}
              </Button>
            )}
            <Button variant="ghost" disabled={busy} onClick={() => void toggle(false)}>
              {t("live.captions.turnOff")}
            </Button>
          </>
        ) : (
          <Button disabled={busy} onClick={() => void toggle(true)}>
            {t("live.captions.turnOn")}
          </Button>
        )}
      </div>
      <p className="text-xs text-[#5b6b84]">{t("live.captions.hostHint")}</p>
      {state.keepDays !== undefined && (
        <p className="text-xs text-[#5b6b84]">{t("live.captions.kept", { days: state.keepDays })}</p>
      )}
      <ErrorText error={error} />
    </div>
  );
}
