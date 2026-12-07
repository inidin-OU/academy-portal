/** Speech-to-text providers: none (uploaded captions) or an OpenAI-compatible transcription endpoint. */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { TranscriptSegment } from "@academy/contracts";
import { outboundFetch } from "../integrations/http.js";

/**
 * Speech-to-text behind an interface (HLD §8.3). `none` relies on uploaded
 * captions; `whisper-http` targets any OpenAI-compatible transcription endpoint
 * (hosted, or a self-hosted Whisper server).
 */
export interface TranscriptionProvider {
  readonly name: string;
  transcribe(audioPath: string, language: string): Promise<TranscriptSegment[]>;
}

/** No speech recognition: videos rely on uploaded captions. */
export class NoTranscription implements TranscriptionProvider {
  readonly name = "none";
  async transcribe(): Promise<TranscriptSegment[]> {
    return [];
  }
}

/** Any OpenAI-compatible transcription endpoint (hosted, Mistral, or a self-hosted Whisper server). */
export class WhisperHttpTranscription implements TranscriptionProvider {
  readonly name = "whisper-http";

  /**
   * `mistral`: Mistral's API takes the segment timestamps without a language (it recognises the
   * language itself) and answers with segments without a response format being asked for.
   */
  constructor(
    private readonly opts: {
      url: string;
      apiKey?: string;
      model: string;
      timeoutMs?: number;
      dialect?: "openai" | "mistral";
    },
  ) {}

  async transcribe(audioPath: string, language: string): Promise<TranscriptSegment[]> {
    return (await this.transcribeTimed(audioPath, language)).segments;
  }

  /** The segments, the seconds of audio heard (for the cost record) and the language the text came back in, when the provider says. */
  async transcribeTimed(
    audioPath: string,
    language: string,
  ): Promise<{ segments: TranscriptSegment[]; seconds: number; language?: string | null }> {
    const audio = await readFile(audioPath);
    // OpenAI's newer models (gpt-4o-transcribe and its kin) give text without segments: they refuse
    // verbose_json and timestamps. Asked for them anyway, a refusal of the format is asked once more without.
    const timed = this.opts.dialect === "mistral" || !PLAIN_TEXT_MODEL.test(this.opts.model);
    try {
      return await this.request(audio, audioPath, language, timed);
    } catch (err) {
      if (timed && this.opts.dialect !== "mistral" && err instanceof FormatRefused)
        return this.request(audio, audioPath, language, false);
      throw err;
    }
  }

  private async request(
    audio: Buffer,
    audioPath: string,
    language: string,
    timed: boolean,
  ): Promise<{ segments: TranscriptSegment[]; seconds: number; language?: string | null }> {
    const form = this.form(audio, audioPath, language, timed);
    const base = this.opts.url.replace(/\/$/, "");
    const res = await outboundFetch(`${base}${base.endsWith("/v1") ? "" : "/v1"}/audio/transcriptions`, {
      method: "POST",
      headers: this.opts.apiKey ? { authorization: `Bearer ${this.opts.apiKey}` } : {},
      body: form,
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? 30 * 60_000),
    });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300);
      if (res.status === 400 && /response_format|verbose_json|timestamp/i.test(detail))
        throw new FormatRefused(`transcription failed: ${res.status} ${detail}`);
      throw new Error(`transcription failed: ${res.status} ${detail}`);
    }
    return transcriptOf((await res.json()) as TranscriptionBody);
  }

  /** The upload form: the audio, the model and, for OpenAI's dialect, the language and response format. */
  private form(audio: Buffer, audioPath: string, language: string, timed: boolean): FormData {
    const mistral = this.opts.dialect === "mistral";
    const form = new FormData();
    const type = audioPath.toLowerCase().endsWith(".wav") ? "audio/wav" : "audio/mpeg";
    form.set("file", new Blob([new Uint8Array(audio)], { type }), basename(audioPath));
    form.set("model", this.opts.model);
    if (!mistral) {
      // An empty language lets the model recognise it (knowledge recordings, ADR 0399).
      if (language) form.set("language", language);
      form.set("response_format", timed ? "verbose_json" : "json");
    }
    if (timed) form.append("timestamp_granularities[]", "segment");
    return form;
  }
}

/** What a transcription endpoint answers (OpenAI's and Mistral's shapes). */
interface TranscriptionBody {
  text?: string;
  segments?: { start: number; end: number; text: string }[];
  duration?: number;
  language?: string | null;
  usage?: { prompt_audio_seconds?: number; seconds?: number };
}

/** The segments, seconds heard and language of an answer. */
function transcriptOf(body: TranscriptionBody): {
  segments: TranscriptSegment[];
  seconds: number;
  language?: string | null;
} {
  let segments = (body.segments ?? [])
    .map((s) => ({ startMs: Math.round(s.start * 1000), endMs: Math.round(s.end * 1000), text: s.text.trim() }))
    .filter((s) => s.text && s.endMs > s.startMs);
  const heard =
    body.duration ?? body.usage?.prompt_audio_seconds ?? body.usage?.seconds ?? (segments.at(-1)?.endMs ?? 0) / 1000;
  // Text without segments: one segment over what was heard (or a nominal second).
  if (!segments.length && body.text?.trim())
    segments = [
      {
        startMs: 0,
        endMs: Math.max(1000, Math.round((Number.isFinite(heard) ? heard : 0) * 1000)),
        text: body.text.trim(),
      },
    ];
  return {
    segments,
    seconds: Number.isFinite(heard) && heard > 0 ? heard : 0,
    language: languageCode(body.language),
  };
}

/** OpenAI's newer speech recognition models: text only, no verbose_json or timestamps. */
const PLAIN_TEXT_MODEL = /^gpt-.*transcribe/i;

/** The provider refused the response format asked for (not an outage). */
class FormatRefused extends Error {}

const NAMED = [
  "de",
  "en",
  "fr",
  "es",
  "it",
  "nl",
  "pt",
  "pl",
  "cs",
  "sk",
  "sl",
  "hr",
  "hu",
  "ro",
  "bg",
  "el",
  "da",
  "sv",
  "no",
  "nb",
  "fi",
  "et",
  "lv",
  "lt",
  "ru",
  "uk",
  "tr",
  "ar",
  "he",
  "zh",
  "ja",
  "ko",
  "hi",
];
const BY_NAME = new Map(
  NAMED.map((c) => [new Intl.DisplayNames(["en"], { type: "language" }).of(c)!.toLowerCase(), c]),
);

/** A provider's language as a code: Whisper says "german", others "de" or "de-DE". */
export function languageCode(language: string | null | undefined): string | null {
  const l = language?.trim().toLowerCase();
  if (!l) return null;
  if (/^[a-z]{2}([-_][a-z]{2})?$/.test(l)) return l.slice(0, 2);
  return BY_NAME.get(l) ?? null;
}
