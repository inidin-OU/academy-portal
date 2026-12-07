"use client";

/**
 * The conversation mode: speaking with the AI turn by turn or live. This file keeps the mode's state, microphone,
 * streams, timers and their cleanups; under `conversation-mode/` are the parts that show it, its timings and the
 * real-time recognition of one turn.
 */
import { useEffect, useRef, useState } from "react";
import type { VoiceAgentRequest } from "@academy/contracts";
import { api, ApiRequestError } from "@/lib/api";
import { levelOf, SPEECH_LEVEL, tapTrack, type MicTap } from "@/lib/audio-capture";
import { useAuth } from "@/lib/auth";
import { useTalkReport } from "@/lib/companion-talk";
import { useI18n } from "@/lib/i18n";
import { PcmPlayer, pcm16, RelaySocket, resample } from "@/lib/relay-client";
import { openMicrophone } from "@/lib/utterance";
import { microphoneError, refreshDictation, useDictation, voiceErrorKey, voiceNoticeOk } from "./dictation";
import { ConversationButton } from "./conversation-mode/button";
import { chime, LIVE_REPORT_MS, OVER_VOICE, STILL_THERE_MS, TURN, type Phase } from "./conversation-mode/common";
import { ConversationStatus } from "./conversation-mode/status";
import { openRelay } from "./conversation-mode/live";
import { runTurns } from "./conversation-mode/turns";

/** Where the answer's speech goes while it streams in. */
export interface VoiceSink {
  /** A sentence's speech; `onStart` when it starts to sound, so its text shows with it (ADR 0212). */
  audio: (contentType: string, base64: string, onStart: () => void) => void;
  off: (reason: "minutes" | "no_voice" | "failed") => void;
  /** Resolves once everything handed on was spoken (or the voice was stopped). */
  played: () => Promise<void>;
}

/**
 * The conversation mode (ADR 0202): the person speaks, a pause ends the turn, the companion answers
 * in writing and aloud sentence by sentence, and listens again. Speaking over the answer stops it.
 * With a speech-to-speech model set up (ADR 0235), the conversation runs live instead: the model
 * hears and speaks itself, and each exchange is kept as text in the conversation. Where the live
 * conversation can't start or breaks off, it goes on turn by turn.
 */
export function ConversationMode({
  ensure,
  ask,
  refresh,
  busy,
  language,
  live: liveAs,
  opener,
  start,
}: {
  /** The conversation (made when there is none yet). */
  ensure: () => Promise<string>;
  /** Sends what was said as a voice turn; resolves when the answer's text has come. */
  ask: (text: string, sink: VoiceSink) => Promise<void>;
  /** Shows the conversation again (after speech-to-speech exchanges were kept). */
  refresh: (conversationId: string) => void;
  busy: boolean;
  /** The language spoken (a language course's partner, ADR 0204); else the person's own. */
  language?: string;
  /** Who the live model is: a practice session's partner, or a language course's or placement's (ADR 0219). */
  live?: VoiceAgentRequest;
  /** Said for the person when a conversation starts empty, so the partner opens it aloud (as the practice's start button does). */
  opener?: string;
  /** Raised to start the mode without a click on the headset (a practice the person chose to speak, ADR 0219 addendum). */
  start?: number;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const { session } = useAuth();
  const view = useDictation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState<Phase>("off");
  const [level, setLevel] = useState(0);
  const [partial, setPartial] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [agentOn, setAgentOn] = useState(false);
  /** The live model speaking (ADR 0237). */
  const [liveModel, setLiveModel] = useState<string | null>(null);
  const run = useRef(0);
  const stopAll = useRef<() => void>(() => {});
  /** The companion learns that a conversation runs here, to show it in its other areas (ADR 0219 addendum). */
  const report = useTalkReport();
  const endRef = useRef<() => void>(() => {});

  // Ends everything when the panel goes.
  useEffect(() => () => stopAll.current(), []);
  /** Started from outside (the practice's "speak" choice): as a click on the headset would. */
  const startRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (start && view?.available) startRef.current();
  }, [start, view?.available]);
  useEffect(() => {
    report?.(phase === "off" ? null : { phase, language: language ?? null, stop: () => endRef.current() });
  }, [phase, language, report]);
  useEffect(() => () => report?.(null), [report]);

  if (!session || !view?.available) return null;
  const token = session.token;

  /** Ends the mode; with a message (it ended by itself or failed), a sound says so too. */
  function end(message: string | null = null) {
    if (message) chime();
    run.current++;
    stopAll.current();
    stopAll.current = () => {};
    setPhase("off");
    setPartial("");
    setLevel(0);
    setAgentOn(false);
    setLiveModel(null);
    setNote(message);
    refreshDictation(token);
  }
  endRef.current = () => end();

  /** The turn-by-turn conversation: listen, recognise, answer aloud, listen again. `first`: a note to show at the start. */
  function startTurns(first: string | null = null) {
    const c = {
      token,
      t,
      language,
      opener,
      view: view!,
      ensure,
      ask,
      run,
      stopAll,
      setPhase,
      setPartial,
      setLevel,
      setNote,
      end,
    };
    return runTurns(first, c);
  }

  /** The live conversation can't go on: turn by turn instead, unless today's minutes are used up. */
  function fallBack(err: unknown) {
    if (err instanceof ApiRequestError && (err.code === "voice_minutes" || err.status === 429))
      return end(t(voiceErrorKey(err)));
    end();
    void startTurns(t("voice.conversation.liveFailed"));
  }

  /**
   * The live conversation (ADR 0235): the model hears and speaks itself. It runs through our relay
   * (ADR 0334): the microphone goes to the relay node as 24 kHz PCM, the model's voice comes back
   * the same way; the browser never connects to OpenAI. A session lasts at most half an hour (and
   * today's minutes); while minutes are left the next one starts on its own and takes up the
   * conversation so far. `next`: such a follow-on session.
   */
  async function startAgent(next = false) {
    const mine = ++run.current;
    if (!next) setNote(null);
    setPhase("starting");
    setAgentOn(true);
    let stream: MediaStream;
    try {
      stream = await openMicrophone();
    } catch (err) {
      return end(t(microphoneError(err)));
    }
    let reported = Date.now();
    let served: string | undefined;
    /** The minutes since the last report: every minute while it runs, and the rest when it ends. */
    const report = () => {
      const now = Date.now();
      const seconds = (now - reported) / 1000;
      reported = now;
      if (seconds >= 1)
        void api.voiceUsage(token, { kind: "agent", seconds, ...(served ? { model: served } : {}) }).catch(() => {});
    };
    const ticker = setInterval(report, LIVE_REPORT_MS);
    /** As turn by turn: a long silence after the last word, heard or spoken, ends the conversation (with its sound). */
    let heard = Date.now();
    const quiet = setInterval(
      () =>
        mine === run.current &&
        Date.now() - heard > TURN.waitMs + STILL_THERE_MS &&
        end(t("voice.conversation.endedQuiet")),
      5_000,
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const live = () => mine === run.current;
    const player = new PcmPlayer(24_000, (playing) => {
      if (!live()) return;
      heard = Date.now();
      setPhase((p) => (playing ? "speaking" : p === "speaking" ? "listening" : p));
    });
    let socket: RelaySocket | null = null;
    let tap: MicTap | null = null;
    let conversationId: string | null = null;
    let connected = false;
    stopAll.current = () => {
      clearInterval(ticker);
      clearInterval(quiet);
      clearTimeout(timer);
      tap?.close();
      socket?.close();
      player.close();
      stream.getTracks().forEach((x) => x.stop());
      report();
      if (conversationId) refresh(conversationId);
    };
    /** The session's time is up: the next one, while minutes are left. */
    const nextSession = () => {
      if (!live()) return;
      stopAll.current();
      void startAgent(true);
    };
    try {
      conversationId = await ensure();
      const id = conversationId;
      const session = await api.voiceAgent(token, id, liveAs ?? {});
      if (!live()) return;
      // The model that speaks: shown, and its minutes recorded against it (ADR 0237).
      served = session.model;
      setLiveModel(session.model);
      // What the person said and what the model answered come as separate events, in either order: kept once both are there.
      let said = "";
      let answered = "";
      /** The answer being spoken, so talking over it can say where it stopped. */
      let item: string | null = null;
      const keep = () => {
        if (!said || !answered) return;
        void api.voiceAgentTurn(token, id, said, answered, session.practiceRelayId).catch(() => {});
        said = "";
        answered = "";
      };
      const relay = new RelaySocket(session, {
        onAudio: (pcm) => live() && player.push(pcm),
        onEvent: (e) => {
          if (!live()) return;
          const transcript = typeof e.transcript === "string" ? e.transcript.trim() : "";
          if (e.type === "input_audio_buffer.speech_started") {
            heard = Date.now();
            // Spoke before the last answer's words came back: that answer stays unpaired.
            if (answered && !said) answered = "";
            // Talked over the answer: it stops here, and the model learns how much of it was heard.
            if (player.playing) {
              const ms = player.heardMs();
              player.stop();
              if (item)
                relay.send({ type: "conversation.item.truncate", item_id: item, content_index: 0, audio_end_ms: ms });
            }
            setPhase("listening");
          } else if (e.type === "input_audio_buffer.speech_stopped") setPhase("thinking");
          else if (e.type === "conversation.item.input_audio_transcription.completed" && transcript) {
            said = said ? `${said} ${transcript}` : transcript;
            setPartial(transcript);
            keep();
          } else if (e.type === "response.output_item.added") {
            const added = e.item as { id?: unknown } | undefined;
            item = typeof added?.id === "string" ? added.id : null;
            player.begin();
          } else if (e.type === "response.output_audio_transcript.done" && transcript) {
            answered = answered ? `${answered} ${transcript}` : transcript;
            keep();
          }
        },
        onClose: (code) => {
          if (!live() || !connected) return;
          // The session reached its time on the relay: the next one; anything else goes on turn by turn.
          if (code === 4408) nextSession();
          else fallBack(new Error(`live connection closed (${code})`));
        },
      });
      socket = relay;
      await relay.ready;
      if (!live()) return;
      // The microphone to the relay, at the session's rate. While the answer plays, only louder speech
      // goes through: its own voice may come back through the microphone.
      let rate = 0;
      tap = await tapTrack(stream.getAudioTracks()[0]!, (frame) => {
        if (!rate || !live()) return;
        const over = player.playing && levelOf(frame) < SPEECH_LEVEL * OVER_VOICE;
        const out = resample(frame, rate, session.sampleRate);
        relay.sendAudio(pcm16(over ? new Float32Array(out.length) : out));
      });
      if (!tap) throw new Error("no audio worklets");
      rate = tap.rate;
      // A spoken conversation opens with the AI saying that it is one (ADR 0321): the model speaks first, its instructions hold the sentence.
      const first = next ? undefined : opener;
      if (session.notice && !first) relay.send({ type: "response.create" });
      // An empty practice conversation: the partner opens it, as after the start button.
      if (first) said = openRelay(relay, first);
      connected = true;
      setPhase("listening");
      // The session ends with its secret (half an hour, or what is left of today's minutes); then the next one, while minutes are left.
      timer = setTimeout(nextSession, Math.max(10_000, new Date(session.expiresAt).getTime() - Date.now()));
    } catch (err) {
      if (!live()) return;
      // Today's minutes used up for a follow-on session: the conversation ends.
      if (next && err instanceof ApiRequestError && err.code === "voice_minutes") return end(t("voice.errors.minutes"));
      fallBack(err);
    }
  }

  startRef.current = () => {
    if (phase !== "off") return;
    // Who hears me, the first time (ADR 0292); it covers both ways of talking.
    void voiceNoticeOk(token, view, i18n, buttonRef.current).then((ok) => {
      if (!ok) return;
      if (view.agent) void startAgent();
      else void startTurns();
    });
  };
  const on = phase !== "off";
  return (
    <div className="contents">
      <ConversationButton
        buttonRef={buttonRef}
        on={on}
        busy={busy}
        phase={phase}
        level={level}
        onToggle={() => (on ? end() : startRef.current())}
      />
      {(on || note) && (
        <ConversationStatus
          on={on}
          phase={phase}
          note={note}
          agentOn={agentOn}
          liveModel={liveModel}
          partial={partial}
          view={view}
          onTurns={() => (end(), void startTurns())}
          onLive={() => (end(), void startAgent())}
        />
      )}
    </div>
  );
}
