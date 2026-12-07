// The conversation mode turn by turn (ADR 0202): listen, recognise, answer aloud, listen again; asked once whether
// the person is still there after a long silence, and ended by limits or three failed recognitions in a row.
import type { Dispatch, RefObject, SetStateAction } from "react";
import { api } from "@/lib/api";
import { SPEECH_LEVEL } from "@/lib/audio-capture";
import { AudioQueue } from "@/lib/audio-queue";
import type { I18n } from "@/lib/i18n";
import { listenUtterance, openMicrophone, type Utterance } from "@/lib/utterance";
import type { VoiceSink } from "../conversation-mode";
import { microphoneError, voiceErrorKey, type useDictation } from "../dictation";
import { chime, OVER_VOICE, STILL_THERE_MS, TURN, type Phase } from "./common";
import { RealtimeTurn } from "./realtime-turn";

/** Where an answer's speech goes: played while the run is current (else only its text shows); `off` as given. */
const sinkOf = (live: () => boolean, player: AudioQueue, off: VoiceSink["off"]): VoiceSink => ({
  audio: (type, data, onStart) => (live() ? player.push(type, data, onStart) : onStart()),
  off,
  played: () => player.idle(),
});

/** A turn's audio recognised on the server, tried once more when recognition failed; the failure that remains. */
async function dictateTurn(token: string, audio: Blob, language: string | undefined) {
  let text = "";
  let failure: unknown = null;
  for (let attempt = 0; attempt < 2 && !text; attempt++) {
    try {
      text = (await api.dictate(token, audio, language, "dialog")).text;
      failure = null;
    } catch (err) {
      failure = err;
      if (voiceErrorKey(err) !== "voice.errors.failed") break;
    }
  }
  return { text, failure };
}

/** What real-time recognition heard of a turn (its seconds recorded), or nothing without it. */
async function heardText(token: string, turn: RealtimeTurn | null) {
  if (!turn) return "";
  const heard = await turn.end();
  void api.voiceUsage(token, { kind: "realtime", seconds: heard.seconds }).catch(() => {});
  return heard.text;
}

/** The voice went quiet: heard (a sound), and said why. */
function voiceOffNote(off: string | null, t: I18n["t"], setNote: (note: string | null) => void) {
  if (off) chime();
  if (off === "minutes") setNote(t("voice.errors.minutes"));
  else if (off) setNote(t("voice.conversation.voiceOff"));
}

/** What a run turn by turn works with: the person, the language, the conversation and the mode's state. */
export interface TurnsOf {
  token: string;
  t: I18n["t"];
  language: string | undefined;
  opener: string | undefined;
  view: NonNullable<ReturnType<typeof useDictation>>;
  ensure: () => Promise<string>;
  ask: (text: string, sink: VoiceSink) => Promise<void>;
  run: RefObject<number>;
  stopAll: RefObject<() => void>;
  setPhase: Dispatch<SetStateAction<Phase>>;
  setPartial: (text: string) => void;
  setLevel: (level: number) => void;
  setNote: (note: string | null) => void;
  end: (message?: string | null) => void;
}

/** One run's listening state: real-time recognition, whether the person was asked, and the conversation. */
interface Listening {
  realtime: RealtimeTurn | null;
  asked: boolean;
  conversationId: string | null;
}

/** One turn's: real-time recognition opening (when speech starts), and the frames heard meanwhile. */
interface Opening {
  starting: Promise<void> | null;
  frames: { frame: Float32Array; rate: number }[];
}

/** A run's listening state and this turn's, the player and whether the run is current. */
interface Ear {
  s: Listening;
  now: Opening;
  player: AudioQueue;
  live: () => boolean;
}

/** Listens for one turn: levels, frames to real-time recognition, and talking over the answer stops it. */
function listenTurn(track: MediaStreamTrack, c: TurnsOf, { s, now, player, live }: Ear) {
  const { token, language, view, setPhase, setPartial, setLevel, setNote } = c;
  return listenUtterance(track, {
    ...TURN,
    waitMs: s.asked ? STILL_THERE_MS : TURN.waitMs,
    waiting: () => !player.busy,
    level: () => (player.busy ? SPEECH_LEVEL * OVER_VOICE : SPEECH_LEVEL),
    onLevel: (l) => live() && setLevel(l),
    onFrame: (frame, rate) => {
      if (s.realtime) s.realtime.push(frame, rate);
      else if (now.starting) now.frames.push({ frame, rate });
    },
    onSpeech: () => {
      // Talked over the answer: the voice stops, here and on the server.
      if (player.busy) {
        player.stop();
        if (s.conversationId) void api.stopVoice(token, s.conversationId).catch(() => {});
      }
      setPhase("listening");
      if (s.asked) {
        s.asked = false;
        setNote(null);
      }
      if (view.realtime && !now.starting) {
        now.starting = api
          .realtimeRecognition(token, language)
          .then((r) => {
            if (!live()) return;
            s.realtime = new RealtimeTurn(r, (text) => live() && setPartial(text));
            for (const f of now.frames.splice(0)) s.realtime.push(f.frame, f.rate);
          })
          .catch(() => undefined);
      }
    },
  });
}

/** The turn-by-turn conversation: listen, recognise, answer aloud, listen again. `first`: a note to show at the start. */
export async function runTurns(first: string | null, c: TurnsOf) {
  const { token, t, language, opener, ensure, ask, run, stopAll, setPhase, setPartial, setNote, end } = c;
  const mine = ++run.current;
  setNote(first);
  setPhase("starting");
  let stream: MediaStream;
  try {
    stream = await openMicrophone();
  } catch (err) {
    return end(t(microphoneError(err)));
  }
  const track = stream.getAudioTracks()[0]!;
  // Speaking while sentences play; back to listening when the last one ends.
  const player = new AudioQueue(
    (playing) => mine === run.current && setPhase((p) => (playing ? "speaking" : p === "speaking" ? "listening" : p)),
  );
  const s: Listening = { realtime: null, asked: false, conversationId: null };
  let utterance: Utterance | null = null;
  stopAll.current = () => {
    utterance?.stop();
    s.realtime?.close();
    player.close();
    stream.getTracks().forEach((x) => x.stop());
  };
  const live = () => mine === run.current;
  /** Recognitions that failed in a row: three end the mode. */
  let failures = 0;

  // An empty practice: the partner opens it aloud before the microphone listens (ADR 0219 addendum).
  if (opener && !(await openAloud(opener, c, s, { player, live }))) return;

  while (live()) {
    if (!player.busy) setPhase("listening");
    setPartial("");
    // Real-time recognition opens its session when speech starts.
    const now: Opening = { starting: null, frames: [] };
    utterance = await listenTurn(track, c, { s, now, player, live });
    if (!utterance) return end(t("voice.errors.unsupported"));
    const audio = await utterance.done;
    if (!live()) return;
    if (!audio) {
      // A minute without a word after the answer: asked once whether the person is still there, then the mode ends.
      if (!s.asked) {
        s.asked = true;
        void askStillThere(c, player, live);
        continue;
      }
      return end(t("voice.conversation.endedQuiet"));
    }
    s.asked = false;
    setPhase("thinking");
    if (now.starting) await now.starting;
    const turn = s.realtime as RealtimeTurn | null;
    s.realtime = null;
    let text = await heardText(token, turn);
    // A failed recognition is tried once more; then the turn is asked again and the mode keeps
    // listening. Only limits, or three failures in a row, end it (ADR 0219 addendum).
    if (!text) {
      const recognised = await dictateTurn(token, audio, language);
      text = recognised.text;
      if (recognised.failure) {
        const key = voiceErrorKey(recognised.failure);
        if (key !== "voice.errors.failed" || ++failures >= 3) return end(t(key));
        if (!live()) return;
        setNote(t("voice.errors.notUnderstood"));
        continue;
      }
    }
    failures = 0;
    if (!live()) return;
    if (!text) {
      setNote(t("voice.errors.notUnderstood"));
      continue;
    }
    setPartial(text);
    s.conversationId ??= await ensure().catch(() => null);
    let off: string | null = null;
    await ask(
      text,
      sinkOf(live, player, (reason) => (off = reason)),
    ).catch(() => undefined);
    // The voice went quiet: heard, not only shown.
    voiceOffNote(off, t, setNote);
    if (!live()) return;
  }
}

/** The question whether the person is still there, in writing and aloud (in their own language and voice). */
async function askStillThere({ token, t, setNote }: TurnsOf, player: AudioQueue, live: () => boolean) {
  const text = t("voice.conversation.stillThere");
  setNote(text);
  try {
    const audio = await api.readAloud(token, text);
    if (live()) player.pushBlob(audio);
  } catch {
    // Then in writing only.
  }
}

/**
 * An empty practice opened aloud by the partner: the conversation made, the opener said for the person. False
 * once the run is no longer current.
 */
async function openAloud(
  opener: string,
  { ensure, ask, setPhase }: TurnsOf,
  s: Listening,
  { player, live }: Pick<Ear, "player" | "live">,
) {
  setPhase("thinking");
  s.conversationId = await ensure().catch(() => null);
  if (!live()) return false;
  await ask(
    opener,
    sinkOf(live, player, () => {}),
  ).catch(() => undefined);
  return live();
}
