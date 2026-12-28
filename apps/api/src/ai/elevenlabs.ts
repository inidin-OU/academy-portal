// ElevenLabs for speech: voices, speech output, two-voice dialogues and speech recognition (ADR 0436).
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { AiVoiceOption, ModelOption, TranscriptSegment } from "@academy/contracts";
import { outboundFetch, ProviderError } from "../integrations/http.js";
import { unreadBody } from "../logging/ignored.js";

/**
 * ElevenLabs over REST (ADR 0436), for speech only: speech output with a voice (`/v1/text-to-speech`),
 * a conversation of several voices (`/v1/text-to-dialogue`, for the two-voice audio version of a
 * course), speech recognition (Scribe, `/v1/speech-to-text`) and its voices (`/v2/voices`).
 *
 * The provider's address is optional: without one, `https://api.elevenlabs.io`. An account with data
 * residency in the EU names its own address, `https://api.eu.residency.elevenlabs.io`. Speech is
 * asked for without logs where the account allows it (`enable_logging=false`, zero retention).
 */

export const ELEVENLABS = "ElevenLabs";
export const ELEVENLABS_BASE = "https://api.elevenlabs.io";

interface ElevenServer {
  endpoint: string | null;
  apiKey: string | null;
}

const base = (c: ElevenServer) => (c.endpoint ?? ELEVENLABS_BASE).replace(/\/$/, "").replace(/\/v1$/, "");
const key = (c: ElevenServer): Record<string, string> => (c.apiKey ? { "xi-api-key": c.apiKey } : {});

async function call(url: string, init: RequestInit, timeoutMs = 120_000): Promise<Response> {
  let res: Response;
  try {
    res = await outboundFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new ProviderError(
      ELEVENLABS,
      0,
      `the server could not be reached: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok)
    throw new ProviderError(
      ELEVENLABS,
      res.status,
      (await res.text().catch(unreadBody("ai.elevenlabs", ""))).slice(0, 300) || res.statusText,
    );
  return res;
}

/**
 * How many characters a model reads in one request (ElevenLabs' models page): v3 5,000,
 * Flash 40,000, the others 10,000. A longer text is read in pieces and the pieces joined.
 */
export function elevenPieceLength(model: string): number {
  if (model.startsWith("eleven_v3")) return 4_500;
  if (model.startsWith("eleven_flash")) return 30_000;
  return 9_000;
}

/** Models that take the language as a code: all but Multilingual v2, which finds it itself. */
const takesLanguage = (model: string) => !model.startsWith("eleven_multilingual_v2");

/** The output: MP3, 44.1 kHz, 64 kbit/s, enough for speech and small for phones. */
export const ELEVEN_OUTPUT = "mp3_44100_64";

/** One piece read aloud; `previous`/`next` keep the tone across pieces. */
async function speakOnce(
  c: ElevenServer & { model: string; voice: string },
  text: string,
  opts: { language?: string; previous?: string; next?: string },
): Promise<Buffer> {
  const lang = opts.language?.slice(0, 2).toLowerCase();
  const body = {
    text,
    model_id: c.model,
    ...(lang && takesLanguage(c.model) ? { language_code: lang } : {}),
    ...(opts.previous ? { previous_text: opts.previous.slice(-1000) } : {}),
    ...(opts.next ? { next_text: opts.next.slice(0, 1000) } : {}),
  };
  const url = `${base(c)}/v1/text-to-speech/${encodeURIComponent(c.voice)}?output_format=${ELEVEN_OUTPUT}`;
  const res = await call(url, {
    method: "POST",
    headers: { ...key(c), "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify(body),
  });
  const audio = Buffer.from(await res.arrayBuffer());
  if (!audio.length) throw new ProviderError(ELEVENLABS, 502, "the server answered without audio");
  return audio;
}

/** A text in pieces of at most `max` characters, cut after a sentence where one ends in time, else at a space. */
function cut(text: string, max: number): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const head = rest.slice(0, max);
    const end = Math.max(
      head.lastIndexOf(". "),
      head.lastIndexOf("! "),
      head.lastIndexOf("? "),
      head.lastIndexOf("\n"),
    );
    const at = end > max / 3 ? end + 1 : head.lastIndexOf(" ") > max / 3 ? head.lastIndexOf(" ") : max;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Reads a text aloud with one voice. Without a voice named it can't read: ElevenLabs has no default
 * voice, so the provider is set up with one (the check asks for it).
 */
export async function elevenSpeak(
  c: ElevenServer & { model: string; voice: string | null },
  text: string,
  language?: string,
): Promise<{ audio: Buffer; contentType: string }> {
  if (!c.voice) throw new ProviderError(ELEVENLABS, 400, "the provider needs a voice to read with");
  const parts = cut(text, elevenPieceLength(c.model));
  const audio: Buffer[] = [];
  for (let i = 0; i < parts.length; i++) {
    audio.push(
      await speakOnce({ ...c, voice: c.voice }, parts[i]!, { language, previous: parts[i - 1], next: parts[i + 1] }),
    );
  }
  return { audio: Buffer.concat(audio), contentType: "audio/mpeg" };
}

/** One line of a conversation: who speaks (a voice id) and what. */
export interface DialogueLine {
  voice: string;
  text: string;
}

/** ElevenLabs reads a conversation reliably up to about this many characters per request (its docs: 2,000). */
export const DIALOGUE_PIECE = 1_800;

/** The lines in requests of at most `DIALOGUE_PIECE` characters, never splitting a line between two requests unless it is longer on its own. */
export function dialoguePieces(lines: DialogueLine[]): DialogueLine[][] {
  const out: DialogueLine[][] = [];
  let current: DialogueLine[] = [];
  let size = 0;
  for (const line of lines) {
    for (const text of cut(line.text, DIALOGUE_PIECE)) {
      if (size + text.length > DIALOGUE_PIECE && current.length) {
        out.push(current);
        current = [];
        size = 0;
      }
      current.push({ voice: line.voice, text });
      size += text.length;
    }
  }
  if (current.length) out.push(current);
  return out;
}

/**
 * A conversation of several voices (Text to Dialogue, model eleven_v3 or newer), in requests of
 * about 1,800 characters, joined. At most ten different voices.
 */
export async function elevenDialogue(
  c: ElevenServer & { model: string },
  lines: DialogueLine[],
  language?: string,
): Promise<{ audio: Buffer; contentType: string; characters: number }> {
  if (new Set(lines.map((l) => l.voice)).size > 10)
    throw new ProviderError(ELEVENLABS, 400, "a conversation takes at most ten voices");
  const lang = language?.slice(0, 2).toLowerCase();
  const audio: Buffer[] = [];
  let characters = 0;
  for (const piece of dialoguePieces(lines)) {
    const body = {
      inputs: piece.map((l) => ({ text: l.text, voice_id: l.voice })),
      model_id: /^eleven_(v3|v4)/.test(c.model) ? c.model : "eleven_v3",
      ...(lang ? { language_code: lang } : {}),
    };
    const res = await call(`${base(c)}/v1/text-to-dialogue?output_format=${ELEVEN_OUTPUT}`, {
      method: "POST",
      headers: { ...key(c), "content-type": "application/json", accept: "audio/mpeg" },
      body: JSON.stringify(body),
    });
    const part = Buffer.from(await res.arrayBuffer());
    if (!part.length) throw new ProviderError(ELEVENLABS, 502, "the server answered without audio");
    audio.push(part);
    characters += piece.reduce((n, l) => n + l.text.length, 0);
  }
  return { audio: Buffer.concat(audio), contentType: "audio/mpeg", characters };
}

interface ScribeWord {
  text?: string;
  type?: string;
  start?: number;
  end?: number;
}

/** Scribe's words as segments: a new one after a sentence ends or after 12 seconds. */
export function scribeSegments(words: ScribeWord[]): TranscriptSegment[] {
  const out: TranscriptSegment[] = [];
  let text = "";
  let start: number | null = null;
  let end = 0;
  const flush = () => {
    if (text.trim() && start !== null)
      out.push({ startMs: Math.round(start * 1000), endMs: Math.round(end * 1000), text: text.trim() });
    text = "";
    start = null;
  };
  for (const w of words) {
    if (w.type === "audio_event") continue;
    const t = w.text ?? "";
    if (w.type !== "spacing" && start === null) start = w.start ?? end;
    text += t;
    if (typeof w.end === "number") end = w.end;
    if (w.type !== "spacing" && (/[.!?]$/.test(t) || (start !== null && end - start >= 12))) flush();
  }
  flush();
  return out;
}

/** Speech recognition at ElevenLabs (Scribe), as the other providers': segments, seconds and the language heard. */
export class ElevenTranscription {
  readonly name = "elevenlabs";
  constructor(private readonly c: ElevenServer & { model: string }) {}

  async transcribe(audioPath: string, language: string): Promise<TranscriptSegment[]> {
    return (await this.transcribeTimed(audioPath, language)).segments;
  }

  async transcribeTimed(
    audioPath: string,
    language: string,
  ): Promise<{ segments: TranscriptSegment[]; seconds: number; language?: string | null }> {
    const form = new FormData();
    form.append("model_id", this.c.model);
    form.append("file", new Blob([new Uint8Array(await readFile(audioPath))]), basename(audioPath));
    if (language) form.append("language_code", language.slice(0, 2).toLowerCase());
    form.append("timestamps_granularity", "word");
    form.append("tag_audio_events", "false");
    let res: Response;
    try {
      res = await call(
        `${base(this.c)}/v1/speech-to-text?enable_logging=false`,
        { method: "POST", headers: key(this.c), body: form },
        300_000,
      );
    } catch (err) {
      // Zero retention is for enterprise accounts only: other accounts are asked again with logs. ElevenLabs
      // says so only in words, with no code of its own (ADR 0527).
      if (
        !(err instanceof ProviderError) ||
        ![400, 403].includes(err.status) ||
        !/logging|retention/i.test(err.message)
      )
        throw asTranscription(err);
      res = await call(
        `${base(this.c)}/v1/speech-to-text`,
        { method: "POST", headers: key(this.c), body: form },
        300_000,
      ).catch((e) => {
        throw asTranscription(e);
      });
    }
    const reply = (await res.json()) as {
      text?: string;
      language_code?: string;
      words?: ScribeWord[];
      audio_duration_secs?: number;
    };
    const words = Array.isArray(reply.words) ? reply.words : [];
    const segments = words.length
      ? scribeSegments(words)
      : reply.text
        ? [{ startMs: 0, endMs: 0, text: reply.text }]
        : [];
    const seconds =
      typeof reply.audio_duration_secs === "number" ? reply.audio_duration_secs : (words.at(-1)?.end ?? 0);
    return {
      segments,
      seconds,
      language: typeof reply.language_code === "string" ? reply.language_code.slice(0, 2) : null,
    };
  }
}

/** The routing reads the status from "transcription failed: <status>", as with the other providers. */
const asTranscription = (err: unknown) =>
  err instanceof ProviderError ? new Error(`transcription failed: ${err.status || 502} ${err.message}`) : err;

/** ElevenLabs' voices: pages of a hundred, at most this many pages. */
const VOICE_PAGES = 10;

interface ElevenVoice {
  voice_id?: string;
  name?: string;
  category?: string;
  labels?: Record<string, string>;
  verified_languages?: { language?: string }[];
}

/**
 * A voice made from a person's recording (cloned, professional) is a real person's (ADR 0315); the
 * ready-made and generated ones are not.
 */
const personVoice = (v: ElevenVoice) =>
  v.category === "cloned" || v.category === "professional" || v.category === "famous";

/** The voices of the account (`/v2/voices`), with their languages. */
export async function elevenVoices(c: ElevenServer): Promise<AiVoiceOption[]> {
  const out: AiVoiceOption[] = [];
  let token: string | null = null;
  for (let page = 0; page < VOICE_PAGES; page++) {
    const res = await call(
      `${base(c)}/v2/voices?page_size=100${token ? `&next_page_token=${encodeURIComponent(token)}` : ""}`,
      { headers: key(c) },
      15_000,
    );
    const reply = (await res.json()) as { voices?: ElevenVoice[]; has_more?: boolean; next_page_token?: string | null };
    for (const v of Array.isArray(reply.voices) ? reply.voices : []) {
      if (!v.voice_id) continue;
      const verified = (v.verified_languages ?? [])
        .map((l) => l.language?.slice(0, 2).toLowerCase())
        .filter((l): l is string => !!l && l.length === 2);
      const labelled = v.labels?.language ? [v.labels.language.slice(0, 2).toLowerCase()] : [];
      const languages = [...new Set([...verified, ...labelled])];
      out.push({
        id: v.voice_id,
        ...(v.name ? { label: v.name } : {}),
        ...(languages.length ? { languages } : {}),
        ...(personVoice(v) ? { own: true } : {}),
      });
    }
    if (!reply.has_more || !reply.next_page_token) break;
    token = reply.next_page_token;
  }
  return out;
}

/** The key opens the account: the list of models is read (free). */
export async function checkElevenLabs(c: ElevenServer): Promise<void> {
  await call(`${base(c)}/v1/models`, { headers: key(c) }, 15_000);
}

/** Scribe's models for speech recognition (ElevenLabs' models page; scribe_v1 is retired). */
export const ELEVEN_SCRIBE_MODELS = ["scribe_v3", "scribe_v2"];

/** The speech models of the account (`/v1/models`, those that read text aloud), or Scribe's for recognition. */
export async function elevenModels(c: ElevenServer, kind: "transcription" | "speech"): Promise<ModelOption[]> {
  if (kind === "transcription") return ELEVEN_SCRIBE_MODELS.map((id) => ({ id }));
  const res = await call(`${base(c)}/v1/models`, { headers: key(c) }, 15_000);
  const list = (await res.json()) as { model_id?: string; name?: string; can_do_text_to_speech?: boolean }[];
  return (Array.isArray(list) ? list : [])
    .filter((m) => m.model_id && m.can_do_text_to_speech !== false && !m.model_id.startsWith("scribe"))
    .map((m) => ({ id: m.model_id!, ...(m.name ? { label: m.name } : {}) }));
}
