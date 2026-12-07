/** Live captions, their translation, and the transcript a session keeps. */
import { z } from "zod";

/** Whether a session's captions are on, the spoken language, and how long its transcript is kept. */
export interface LiveCaptions {
  on: boolean;
  /** Spoken language (ISO 639-1, e.g. "de"); null until captions were first turned on. */
  language: string | null;
  /**
   * Days the transcript is kept after the session (the session's recording period, else the
   * organisation's; ADR 0333). Absent where only on and language are sent (the switch's event).
   */
  keepDays?: number;
}

/** One line of the transcript: who said what, when. */
export interface TranscriptLine {
  id: string;
  speakerId: string | null;
  speakerName: string;
  /** The spoken language. */
  language: string;
  text: string;
  spokenAt: string;
}

/** Languages captions are spoken in (speech recognition) and shown in. */
export const SPOKEN_LANGUAGES = ["de", "en", "fr", "es", "it", "nl", "pl", "pt", "tr", "uk", "ar", "zh"] as const;
/** Languages captions can be translated into (DeepL target codes). */
export const CAPTION_LANGUAGES = [
  "DE",
  "EN-GB",
  "EN-US",
  "FR",
  "ES",
  "IT",
  "NL",
  "PL",
  "PT-PT",
  "PT-BR",
  "TR",
  "UK",
  "AR",
  "ZH",
] as const;
/** One language captions can be translated into. */
export type CaptionLanguage = (typeof CAPTION_LANGUAGES)[number];

/** Turns captions on or off, and sets the spoken language. */
export const SetCaptionsRequest = z.object({
  on: z.boolean(),
  language: z.enum(SPOKEN_LANGUAGES).optional(),
});
/** The captions switch, as parsed. */
export type SetCaptionsRequest = z.infer<typeof SetCaptionsRequest>;

/** The language I read captions in; null: as spoken. */
export const CaptionLanguageRequest = z.object({ language: z.enum(CAPTION_LANGUAGES).nullable() });
/** My caption language, as parsed. */
export type CaptionLanguageRequest = z.infer<typeof CaptionLanguageRequest>;

/** A session's transcript, in the spoken language or a translation, with when it is deleted. */
export interface Transcript {
  session: { id: string; title: string; startedAt: string | null; endedAt: string | null };
  lines: TranscriptLine[];
  /** The language the lines are shown in: spoken, or the one asked for. */
  language: string;
  /** Days the transcript is kept after the session (ADR 0333). */
  keepDays: number;
  /** When the transcript is deleted: the end of the session plus `keepDays`; null while it hasn't ended. */
  deletesAt: string | null;
}
