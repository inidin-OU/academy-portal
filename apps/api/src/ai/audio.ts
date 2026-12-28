/**
 * Speech for AI providers (ADR 0114): speech recognition (`/v1/audio/transcriptions`) and speech
 * output (`/v1/audio/speech`) at OpenAI, Mistral or an own OpenAI-compatible server, behind the
 * same routing as the language models: a task's providers in order, paused or over budget ones
 * last, and a cost record per call.
 *
 * This file holds the voices (speakers, the pick per listener, the kept lists) and the routed speech
 * output that needs them. Under audio/: recognition, the request to one provider, assessment, Mistral's paged
 * voice list and the helpers they share.
 */
import {
  MISTRAL_DEFAULT_VOICE,
  readsAloud,
  voicesForModel,
  type AiSpeechPurpose,
  type AiVoiceOption,
  type ListAiVoicesResponse,
  type AiVendor,
} from "@academy/contracts";
import { ProviderError, providerCall } from "../integrations/http.js";
import { azureVoices } from "./azure-speech.js";
import { elevenVoices } from "./elevenlabs.js";
import { serverBase, VENDOR_NAMES, type ChainLink } from "./connections.js";
import { gaveUp } from "./fell-back.js";
import type { OnOutage } from "./outages.js";
import type { FellBack } from "./provider.js";
import { fallbackCode, type Breaker } from "./routed.js";
import { auth, served, v1, type AudioServed } from "./audio/common.js";
import { mistralVoices } from "./audio/mistral-voices.js";
import { OPENAI_VOICES, speak, type RoutedAudio, type SpokenAudio } from "./audio/speech.js";
import { pickVoice, speakers, VOXTRAL2_SPEAKER, type PickedVoice } from "./audio/voices.js";
import { warnIgnored } from "../logging/ignored.js";
// The cost record of a speech call lives beside it (its callers import it from here).
export { recordAudio } from "./audio-usage.js";
export type { AudioServed } from "./audio/common.js";
export {
  checkTranscription,
  RoutedTranscription,
  silence,
  transcriptionClient,
  type TimedTranscription,
} from "./audio/transcription.js";
export {
  markedSpeech,
  OPENAI_VOICES,
  pronunciation,
  speak,
  type RoutedAudio,
  type SpokenAudio,
} from "./audio/speech.js";
export { RoutedPronunciation } from "./audio/assessment.js";
export { mistralOwnVoice, pickVoice, type PickedVoice, type VoiceWish } from "./audio/voices.js";

/** How long a provider's list of voices is kept. */
const VOICES_TTL_MS = 60 * 60_000;
const kept = new Map<string, { at: number; list: ListAiVoicesResponse }>();

/**
 * A provider's voices, kept for an hour; null when the list can't be read now. With its speech
 * model given, only the voices that model reads (Mistral's older models: the older voices).
 */
export async function providerVoices(link: {
  connectionId: string;
  vendor: AiVendor;
  endpoint: string | null;
  apiKey: string | null;
  model?: string;
}): Promise<ListAiVoicesResponse | null> {
  const fit = (list: ListAiVoicesResponse) => ({
    ...list,
    voices: voicesForModel(link.vendor, link.model ?? null, list.voices),
  });
  const hit = kept.get(link.connectionId);
  if (hit && Date.now() - hit.at < VOICES_TTL_MS) return fit(hit.list);
  try {
    const list = await listVoices(link);
    if (kept.size > 500) kept.clear();
    kept.set(link.connectionId, { at: Date.now(), list });
    return fit(list);
  } catch {
    return null;
  }
}

/**
 * Whether a provider reads a language aloud (ADR 0238). Only Mistral's voice list is asked, and only
 * for a language it reads with an own voice.
 */
export async function readsIn(link: ChainLink, language: string): Promise<boolean> {
  if (link.vendor !== "mistral" || readsAloud("mistral", language)) return readsAloud(link.vendor, language);
  const voices = (await providerVoices(link))?.voices ?? [];
  return readsAloud(
    "mistral",
    language,
    voices.flatMap((v) => v.languages ?? []),
  );
}

/** Forgets a provider's kept voices (after its key or address changed). */
export const forgetVoices = (connectionId: string) => kept.delete(connectionId);

/** Checks the model reads with this key and voice: one word. */
export async function checkSpeechOutput(c: Parameters<typeof speak>[0]): Promise<void> {
  const listed =
    c.vendor === "mistral"
      ? ((
          await listVoices(c).catch(
            warnIgnored(
              "ai.voices-list",
              "Mistral's voice list couldn't be read: the check takes the model's own voices",
              null,
            ),
          )
        )?.voices ?? null)
      : null;
  const catalog = listed && voicesForModel(c.vendor, c.model, listed);
  const picked = pickVoice(c.vendor, c.voice, catalog);
  await speak({ ...c, voice: picked.voice }, "Hallo.");
}

/** Mistral reads long texts in pieces of about this many characters, cut at sentence ends. */
const MISTRAL_PIECE = 1200;

/** A text in pieces of at most `max` characters, cut after a sentence where one ends in time, else at a space. */
export function pieces(text: string, max: number): string[] {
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
    const cut = end > max / 3 ? end + 1 : head.lastIndexOf(" ") > max / 3 ? head.lastIndexOf(" ") : max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** A refusal of what was asked (a voice, a mark), not an outage: another voice may still read it. */
const refused = (err: unknown) => err instanceof ProviderError && [400, 404, 422].includes(err.status);

/**
 * Reads with Mistral: in pieces (one MP3 after the other), and when Mistral refuses the voice
 * picked (ADR 0118), once more without the mood's mark, then with the provider's own voice, then
 * with its default (English, neutral). The first refusal is what is reported when none reads.
 */
async function speakMistral(link: ChainLink, picked: PickedVoice, text: string): Promise<SpokenAudio> {
  const tries: { voice: string | null; mark: string }[] = [picked];
  if (picked.mark) tries.push({ voice: picked.voice, mark: "" });
  if (link.voice && link.voice !== picked.voice)
    tries.push({ voice: VOXTRAL2_SPEAKER.test(link.voice) ? `${link.voice}_neutral` : link.voice, mark: "" });
  tries.push({ voice: `${MISTRAL_DEFAULT_VOICE}_neutral`, mark: "" });
  let first: unknown;
  const seen = new Set<string>();
  for (const t of tries) {
    const key = `${t.voice}|${t.mark}`;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const parts: Buffer[] = [];
      let contentType = "audio/mpeg";
      // The mood's mark holds until the next one: each piece starts with it.
      for (const piece of pieces(text, MISTRAL_PIECE)) {
        const spoken = await speak({ ...link, voice: t.voice }, `${t.mark}${piece}`);
        parts.push(spoken.audio);
        contentType = spoken.contentType;
      }
      return { audio: Buffer.concat(parts), contentType };
    } catch (err) {
      first ??= err;
      if (!refused(err)) throw err;
    }
  }
  throw first;
}

/** A task's speech output behind one provider, like the language models: paused or over budget ones last. */
export class RoutedSpeech {
  constructor(
    /** The providers in order; the first is the one that reads when all is well. */
    readonly links: ChainLink[],
    private readonly breaker: Breaker,
    private readonly purpose: AiSpeechPurpose,
    private readonly onServed?: (s: AudioServed) => void | Promise<void>,
    /**
     * Every provider failed (ADR 0547): only the platform's chains report it; a dialogue's line by line
     * reading takes it over.
     */
    readonly onOutage?: OnOutage,
  ) {}

  /** Reads the text in the listener's language, with their own speaker per provider where they chose one. */
  async speak(text: string, listener: { language?: string; choices?: Map<string, string> } = {}): Promise<RoutedAudio> {
    // Those that read the language first (ADR 0238), then the rest, so a voice of another language is the last resort.
    const reads = listener.language
      ? await Promise.all(this.links.map((l) => readsIn(l, listener.language!)))
      : this.links.map(() => true);
    const ready = (l: ChainLink) => !l.overBudget && !this.breaker.paused(l.modelId);
    const rank = (l: ChainLink, i: number) => (reads[i] ? 0 : 2) + (ready(l) ? 0 : 1);
    const order = this.links
      .map((l, i) => ({ l, r: rank(l, i), i }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.l);
    let last: unknown;
    const fellBack: FellBack[] = [];
    for (const link of order) {
      try {
        const catalog = (await providerVoices(link))?.voices ?? null;
        const picked = pickVoice(link.vendor, link.voice, catalog, {
          language: listener.language,
          purpose: this.purpose,
          chosen: listener.choices?.get(link.connectionId) ?? null,
        });
        const spoken =
          link.vendor === "mistral"
            ? await speakMistral(link, picked, text)
            : await speak({ ...link, voice: picked.voice }, `${picked.mark}${text}`, listener.language);
        await this.onServed?.(
          served(
            link,
            link.inputPrice === null ? null : (text.length / 1_000_000) * link.inputPrice,
            { characters: text.length },
            fellBack,
          ),
        );
        return {
          ...spoken,
          by: { connectionId: link.connectionId, vendor: link.vendor, model: link.model, voice: picked.voice ?? null },
        };
      } catch (err) {
        this.breaker.trip(link.modelId, err);
        fellBack.push(gaveUp(link, fallbackCode(err), err));
        last = err;
      }
    }
    this.onOutage?.("speech", fellBack);
    throw last;
  }
}

/**
 * The voices a provider's speech model may read with, as speakers: OpenAI's fixed ones, Mistral's
 * from its list of voices, an own server's list where it has one (else the voice is typed in).
 * Sorted by language, then name, so the voices for one language stand together.
 */
export async function listVoices(c: {
  vendor: AiVendor;
  endpoint: string | null;
  apiKey: string | null;
}): Promise<ListAiVoicesResponse> {
  if (c.vendor === "openai" && !c.endpoint) return { voices: OPENAI_VOICES.map((id) => ({ id })), listed: true };
  if (c.vendor === "elevenlabs") {
    // Voices without a language last, as below.
    const lang = (v: AiVoiceOption) => v.languages?.[0];
    const voices = (await elevenVoices(c)).sort(
      (a, b) =>
        (lang(a) === undefined ? 1 : 0) - (lang(b) === undefined ? 1 : 0) ||
        (lang(a) ?? "").localeCompare(lang(b) ?? "") ||
        (a.label ?? a.id).localeCompare(b.label ?? b.id),
    );
    return { voices, listed: true };
  }
  if (c.vendor === "azure")
    return {
      voices: (await azureVoices(c)).sort(
        (a, b) =>
          (a.languages?.[0] ?? "").localeCompare(b.languages?.[0] ?? "") ||
          (a.label ?? a.id).localeCompare(b.label ?? b.id),
      ),
      listed: true,
    };
  let raw: unknown[] | undefined;
  if (c.vendor === "mistral") raw = await mistralVoices(c);
  else {
    const provider = c.vendor === "compatible" ? new URL(serverBase(c)).host : VENDOR_NAMES[c.vendor];
    let reply: { items?: unknown; data?: unknown; voices?: unknown };
    try {
      reply = await providerCall(provider, `${v1(serverBase(c))}/audio/voices`, auth(c.apiKey), { timeoutMs: 15_000 });
    } catch (err) {
      if (c.vendor === "compatible" && err instanceof ProviderError && [404, 405, 501].includes(err.status))
        return { voices: [], listed: false };
      throw err;
    }
    raw = [reply?.items, reply?.data, reply?.voices].find(Array.isArray) as unknown[] | undefined;
    if (!raw) return c.vendor === "compatible" ? { voices: [], listed: false } : { voices: [], listed: true };
  }
  const voices = speakers(raw, c.vendor);
  // Voices without a language come last.
  const lang = (v: AiVoiceOption) => v.languages?.[0];
  const byLanguage = (a: AiVoiceOption, b: AiVoiceOption) =>
    (lang(a) === undefined ? 1 : 0) - (lang(b) === undefined ? 1 : 0) || (lang(a) ?? "").localeCompare(lang(b) ?? "");
  return {
    voices: voices.sort((a, b) => byLanguage(a, b) || (a.label ?? a.id).localeCompare(b.label ?? b.id)),
    listed: true,
  };
}
