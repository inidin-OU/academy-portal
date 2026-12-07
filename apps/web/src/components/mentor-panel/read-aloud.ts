// The mentor panel's reading aloud: an answer fetched as speech passage by passage (each passage in the voice of
// its language, ADR 0219) and played in turn, the next one fetched while this one sounds.
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { MentorMessage } from "@academy/contracts";
import { api, ApiRequestError } from "@/lib/api";
import type { useAuth } from "@/lib/auth";
import type { I18n } from "@/lib/i18n";
import { SPOKEN_MAX, spokenText } from "@/lib/spoken-text";

/** What reading aloud works with: the person, the answer being read, the audio playing, and the read count. */
export interface ReadAloud {
  session: ReturnType<typeof useAuth>["session"];
  reading: { id: string; loading: boolean } | null;
  stopReading: () => void;
  setReadError: Dispatch<SetStateAction<{ id: string; text: string } | null>>;
  setReading: Dispatch<SetStateAction<{ id: string; loading: boolean } | null>>;
  readRun: RefObject<number>;
  playing: RefObject<{ audio: HTMLAudioElement; url: string } | null>;
  mentorError: (err: unknown) => string;
  t: I18n["t"];
}

/** Reads an answer aloud; a second click on the same answer stops it, a click on another switches. */
export async function readMessage(message: MentorMessage, r: ReadAloud) {
  const { session, reading, stopReading, setReadError, setReading, readRun, playing, mentorError, t } = r;
  if (!session) return;
  const same = reading?.id === message.id;
  stopReading();
  setReadError(null);
  if (same) return;
  const run = readRun.current;
  setReading({ id: message.id, loading: true });
  const failed = (text: string) => {
    if (run !== readRun.current) return;
    stopReading();
    setReadError({ id: message.id, text });
  };
  // A partner's answer is read passage by passage, each by a voice of its language (ADR 0219).
  const pieces = message.parts?.length
    ? message.parts
    : [{ text: spokenText(message.text) || message.text.trim().slice(0, SPOKEN_MAX), language: null }];
  const fetchPiece = (i: number) =>
    api.mentorSpeech(session.token, pieces[i]!.text.slice(0, SPOKEN_MAX), pieces[i]!.language ?? undefined);
  try {
    let next: Promise<Blob> | null = fetchPiece(0);
    for (let i = 0; next; i++) {
      const blob = await next;
      if (run !== readRun.current) return;
      // The next passage is on its way while this one sounds.
      next = i + 1 < pieces.length ? fetchPiece(i + 1) : null;
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      playing.current = { audio, url };
      const ended = new Promise<void>((resolve, reject) => {
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error("audio"));
      });
      setReading({ id: message.id, loading: false });
      await audio.play();
      await ended;
      URL.revokeObjectURL(url);
      if (run !== readRun.current) return;
    }
    stopReading();
  } catch (err) {
    failed(err instanceof ApiRequestError ? mentorError(err) : t("mentor.readAloudFailed"));
  }
}

/** Stops the voice: the reads so far are dropped, and the audio playing stops and lets its address go. */
export function stopAudio(
  readRun: RefObject<number>,
  playing: RefObject<{ audio: HTMLAudioElement; url: string } | null>,
) {
  readRun.current++;
  const p = playing.current;
  if (p) {
    p.audio.pause();
    URL.revokeObjectURL(p.url);
    playing.current = null;
  }
}
