"use client";

/**
 * The deck's presenter (ADR 0170): a talking LiveAvatar that says each slide's script while
 * presenting and answers questions in between. Its picture shows where a slide places it (an
 * `avatar` item), else in a corner of the player; it is always marked as an AI avatar.
 * The live session's state and effects and the dialog's form and frame live here; the live bar, the avatar
 * pictures and the dialog's settings are in presenter/.
 */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { AiAvatar, DeckPresenter, PresenterState } from "@academy/contracts";
import { Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useConsentMark } from "@/components/likeness-consents";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { ensureVoiceNotice } from "@/lib/privacy-choices";
import { AvatarLink } from "@/lib/avatar-link";
import {
  DIALOG,
  END_AFTER_LAST_MS,
  GREETING_MAX_MS,
  GREETING_WAIT_MS,
  type Phase,
  type Speech,
} from "./presenter/common";
import { LiveBar } from "./presenter/live-bar";
import { AvatarChoice, PresenterSettings } from "./presenter/dialog-parts";

export { AvatarLive, AvatarView, FloatingAvatar } from "./presenter/avatar";

/**
 * The presenter, live, under the player: starts a session on request, says the script of each slide
 * shown (`slide` changes when the slide does, also to the same frame again), reports when a script
 * was said to its end (`onSpoken`), and takes questions held to talk or typed. Through our servers
 * only (ADR 0335): the picture from our LiveKit room, the microphone to our relay node, which has the
 * scripts and says the one of the slide (`frame`) the browser names.
 */
export function LivePresenter({
  presentationId,
  presenter,
  slide,
  frame,
  script,
  isLast,
  onStream,
  onSpoken,
}: {
  presentationId: string;
  presenter: DeckPresenter;
  /** The slide shown (its step and frame), or null on the overview. */
  slide: string | null;
  /** Its frame: the node says the script it holds for it. */
  frame: string | null;
  script: string;
  isLast: boolean;
  onStream: (stream: MediaStream | null) => void;
  onSpoken: () => void;
}) {
  const { session } = useAuth();
  const i18n = useI18n();
  const errorText = useErrorText();
  const [state, setState] = useState<PresenterState | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [speech, setSpeechState] = useState<Speech>("idle");
  const [left, setLeft] = useState(0);
  const [talking, setTalking] = useState(false);
  const [typed, setTyped] = useState("");
  const [caption, setCaption] = useState("");
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLVideoElement>(null);
  const live = useRef<{ link: AvatarLink; id: string } | null>(null);
  const speechRef = useRef<Speech>("idle");
  const greeted = useRef(false);
  const ending = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The latest of what the SDK's events need.
  const latest = useRef({ slide, frame, script, isLast, onSpoken, autoAdvance: presenter.autoAdvance });
  latest.current = { slide, frame, script, isLast, onSpoken, autoAdvance: presenter.autoAdvance };

  const setSpeech = (s: Speech) => {
    speechRef.current = s;
    setSpeechState(s);
  };
  const stopEnding = () => {
    if (ending.current) clearTimeout(ending.current);
    ending.current = null;
  };

  const loadState = useCallback(() => {
    if (!session) return;
    api.presenterState(session.token, presentationId).then(setState, () => setState(null));
  }, [session, presentationId]);
  useEffect(loadState, [loadState]);

  const finish = useCallback(async () => {
    stopEnding();
    const current = live.current;
    live.current = null;
    setPhase("idle");
    setSpeech("idle");
    setTalking(false);
    setCaption("");
    onStream(null);
    if (!current) return;
    current.link.close();
    if (session) await api.endPresenter(session.token, current.id).catch(() => {});
    loadState();
  }, [session, onStream, loadState]);

  // Leaving the page ends the session (and its billing).
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => () => void finishRef.current(), []);

  useEffect(() => {
    if (phase !== "live") return;
    const id = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(id);
  }, [phase]);
  useEffect(() => {
    if (phase === "live" && left <= 0) void finish();
  }, [phase, left, finish]);

  /** Says the script of the slide shown; a slide without one waits for the viewer. */
  const sayCurrent = useCallback(() => {
    const link = live.current?.link;
    if (!link) return;
    stopEnding();
    const { slide: shown, frame: at, script: text } = latest.current;
    if (shown && at && text.trim()) {
      link.say(at);
      setSpeech("requested");
    } else {
      link.interrupt();
      setSpeech("idle");
    }
  }, []);

  // A new slide: whatever was said or asked stops, and its script follows.
  useEffect(() => {
    if (phase !== "live" || speechRef.current === "greeting") return;
    setTalking(false);
    sayCurrent();
  }, [slide, phase, sayCurrent]);

  async function start() {
    if (!session) return;
    // The picture comes from LiveAvatar (HeyGen), the voice that hears and answers from OpenAI, both through our servers: the first time after its notice (ADR 0292, 0335).
    if (
      !(await ensureVoiceNotice(
        session.token,
        { vendors: ["liveavatar", "openai"], whose: null, avatar: true },
        i18n,
        askConfirm,
      ))
    )
      return;
    setError(null);
    setPhase("connecting");
    try {
      const { session: s } = await api.startPresenter(session.token, presentationId);
      // The greeting first (the node says it once the session is ready); the first slide follows its end.
      greeted.current = false;
      setSpeech("greeting");
      // No microphone until the viewer holds the button to ask something.
      const link = new AvatarLink(s, {
        onStream: (stream) => {
          const el = audio.current;
          if (el) {
            el.srcObject = stream;
            if (stream) void el.play().catch(() => {});
          }
          onStream(stream);
        },
        onEvent: (e) => {
          const purpose = e.purpose;
          if (e.type === "avatar.speak_started") {
            if (purpose === "opening") greeted.current = true;
            if (purpose === "say" && speechRef.current === "requested") setSpeech("speaking");
          } else if (e.type === "avatar.speak_ended") {
            const now = speechRef.current;
            if (purpose === "opening" && now === "greeting") return sayCurrent();
            // Only the script of the slide shown counts (one cut short on the way is reported as interrupted).
            if (purpose !== "say" || e.frame !== latest.current.frame || (now !== "speaking" && now !== "requested"))
              return;
            // A slide without a script at the node: waits for the viewer.
            if (e.empty) return setSpeech("idle");
            setSpeech("idle");
            if (latest.current.isLast) {
              ending.current = setTimeout(() => void finishRef.current(), END_AFTER_LAST_MS);
              return;
            }
            if (latest.current.autoAdvance) latest.current.onSpoken();
          } else if (e.type === "response.output_audio_transcript.done" && typeof e.transcript === "string")
            setCaption(e.transcript);
        },
        onClosed: () => void finishRef.current(),
      });
      live.current = { link, id: s.id };
      await link.start();
      setLeft(s.maxSeconds);
      setPhase("live");
      const afterGreeting = (ms: number, unlessStarted: boolean) =>
        setTimeout(() => {
          if (speechRef.current === "greeting" && live.current?.link === link && !(unlessStarted && greeted.current))
            sayCurrent();
        }, ms);
      afterGreeting(GREETING_WAIT_MS, true);
      afterGreeting(GREETING_MAX_MS, false);
    } catch (err) {
      setError(errorText(err));
      await finish();
    }
  }

  /** Holding the button: the presentation pauses and the microphone listens; letting go sends the question. */
  async function talk(on: boolean) {
    const link = live.current?.link;
    if (!link || on === talking) return;
    setTalking(on);
    try {
      if (on) {
        stopEnding();
        link.interrupt();
        setSpeech("asking");
      }
      // The microphone is asked for the first time a question is held; it sends only while held.
      await link.listen(on);
    } catch (err) {
      setTalking(false);
      setError(errorText(err));
    }
  }

  function ask(e: FormEvent) {
    e.preventDefault();
    const text = typed.trim();
    const link = live.current?.link;
    if (!text || !link) return;
    stopEnding();
    setSpeech("asking");
    link.ask(text);
    setTyped("");
  }

  /** After a question: on with the presentation (the next slide, or this one's script again on the last). */
  function goOn() {
    setSpeech("idle");
    if (latest.current.isLast) sayCurrent();
    else latest.current.onSpoken();
  }

  return (
    <LiveBar
      audio={audio}
      state={state}
      phase={phase}
      speech={speech}
      questions={presenter.questions}
      talking={talking}
      typed={typed}
      caption={caption}
      error={error}
      left={left}
      onStart={start}
      onTalk={talk}
      onAsk={ask}
      onTyped={setTyped}
      onGoOn={goOn}
      onFinish={finish}
    />
  );
}

/** Editor: choosing the deck's presenter (avatar, voice, language, how it presents and how long). */
export function PresenterDialog({
  presentationId,
  presenter,
  onSave,
  onRemove,
  onClose,
}: {
  presentationId: string;
  presenter: DeckPresenter | undefined;
  /** `everywhere`: give every slide of the path a place for it. */
  onSave: (presenter: DeckPresenter, everywhere: boolean) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const consentMark = useConsentMark();
  const errorText = useErrorText();
  const [connected, setConnected] = useState<boolean | null>(null);
  const [own, setOwn] = useState(false);
  const [avatars, setAvatars] = useState<AiAvatar[]>([]);
  const [more, setMore] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [everywhere, setEverywhere] = useState(!presenter);
  const [form, setForm] = useState<DeckPresenter>(
    presenter ?? {
      provider: "liveavatar",
      avatarId: "",
      avatarName: "",
      voiceId: null,
      language: "de",
      autoAdvance: true,
      questions: true,
      maxSessionMinutes: 15,
      dailyMinutes: 30,
    },
  );
  const set = (patch: Partial<DeckPresenter>) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    if (!session) return;
    api.presenterState(session.token, presentationId).then(
      (s) => setConnected(s.connected),
      (e) => setError(errorText(e)),
    );
  }, [session, presentationId, errorText]);

  const loadAvatars = useCallback(
    (token?: string) => {
      if (!session) return;
      api.liveTutorAvatars(session.token, { ...(own ? { own: "1" as const } : {}), ...(token ? { token } : {}) }).then(
        (r) => {
          setAvatars((a) => (token ? [...a, ...r.items] : r.items));
          setMore(r.next);
        },
        (e) => setError(errorText(e)),
      );
    },
    [session, own, errorText],
  );
  useEffect(() => {
    if (connected) loadAvatars();
  }, [connected, loadAvatars]);

  const pick = (a: AiAvatar) =>
    set({
      avatarId: a.id,
      avatarName: a.name,
      previewUrl: a.imageUrl?.startsWith("https://") ? a.imageUrl : undefined,
    });

  return (
    <div
      className={DIALOG}
      role="dialog"
      aria-modal
      aria-label={t("studio.presentations.presenter.title")}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col gap-3 overflow-hidden rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-semibold">{t("studio.presentations.presenter.title")}</h2>
          <p className="mt-1 text-sm text-slate-500">{t("studio.presentations.presenter.intro")}</p>
        </div>
        <ErrorText error={error} />
        {connected === null ? (
          !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : !connected ? (
          <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <p>{t("studio.presentations.presenter.setupNeeded")}</p>
            {can(session?.user, "manageOrg") && (
              <Link
                href="/admin/integrations"
                className="inline-flex rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700"
              >
                {t("studio.presentations.presenter.toIntegrations")}
              </Link>
            )}
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            <AvatarChoice
              avatars={avatars}
              own={own}
              onOwn={setOwn}
              selected={form.avatarId}
              onPick={pick}
              consentMark={consentMark}
              more={more}
              onMore={loadAvatars}
            />
            <PresenterSettings form={form} set={set} everywhere={everywhere} onEverywhere={setEverywhere} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {presenter && (
            <Button variant="ghost" className="text-red-600" onClick={onRemove}>
              {t("studio.presentations.presenter.remove")}
            </Button>
          )}
          <span className="flex-1" />
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          {connected && (
            <Button disabled={!form.avatarId} onClick={() => onSave(form, everywhere)}>
              {t("studio.presentations.presenter.save")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
