// Azure AI Speech: speech recognition and speech output on an organisation's own Azure resource or region.
import { readFile } from "node:fs/promises";
import type { AiVoiceOption, PronunciationResult, TranscriptSegment } from "@academy/contracts";
import { outboundFetch, ProviderError } from "../integrations/http.js";
import { unreadBody } from "../logging/ignored.js";

/**
 * Azure AI Speech over REST (ADR 0202), for speech only: recognition of short audio, speech output
 * with SSML (pace and pronunciation per word), its voices, and pronunciation assessment. The
 * provider's address names the region or the resource:
 * `https://<region>.api.cognitive.microsoft.com` (regional hosts for recognition and output) or
 * `https://<resource>.cognitiveservices.azure.com` (one host with paths).
 */

const NAME = "Azure AI Speech";

interface AzureServer {
  endpoint: string | null;
  apiKey: string | null;
}

/** The hosts of a region or a resource. */
export function azureHosts(endpoint: string | null): { stt: string; tts: string; token: string; voices: string } {
  if (!endpoint)
    throw new ProviderError(
      NAME,
      400,
      "the provider needs its region's address, e.g. https://westeurope.api.cognitive.microsoft.com",
    );
  const url = new URL(endpoint);
  // A resource's own host, or any address outside Microsoft's (a proxy): one host with paths.
  const resource =
    url.hostname.endsWith(".cognitiveservices.azure.com") || !/\.(microsoft|azure)\.com$/.test(url.hostname);
  if (resource) {
    const base = `${url.protocol}//${url.host}`;
    return {
      stt: `${base}/stt/speech/recognition/conversation/cognitiveservices/v1`,
      tts: `${base}/tts/cognitiveservices/v1`,
      token: `${base}/sts/v1.0/issueToken`,
      voices: `${base}/tts/cognitiveservices/voices/list`,
    };
  }
  // A regional address (westeurope.api.cognitive.microsoft.com, westeurope.stt.speech.microsoft.com …): the region is its first label.
  const region = url.hostname.split(".")[0]!;
  return {
    stt: `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1`,
    tts: `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
    token: `https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`,
    voices: `https://${region}.tts.speech.microsoft.com/cognitiveservices/voices/list`,
  };
}

/** Azure wants a locale: a language alone gets its usual one. */
const LOCALES: Record<string, string> = {
  de: "de-DE",
  en: "en-GB",
  fr: "fr-FR",
  es: "es-ES",
  it: "it-IT",
  pt: "pt-PT",
  nl: "nl-NL",
  pl: "pl-PL",
  sv: "sv-SE",
  da: "da-DK",
  fi: "fi-FI",
  nb: "nb-NO",
  no: "nb-NO",
  cs: "cs-CZ",
  et: "et-EE",
  el: "el-GR",
  hu: "hu-HU",
  ro: "ro-RO",
  sk: "sk-SK",
  sl: "sl-SI",
  hr: "hr-HR",
  bg: "bg-BG",
  lt: "lt-LT",
  lv: "lv-LV",
  ga: "ga-IE",
  mt: "mt-MT",
  ru: "ru-RU",
  uk: "uk-UA",
  tr: "tr-TR",
  ja: "ja-JP",
  ko: "ko-KR",
  zh: "zh-CN",
  ar: "ar-SA",
  hi: "hi-IN",
};
export const azureLocale = (language: string) =>
  /^[a-z]{2}-[A-Z]{2}$/.test(language) ? language : (LOCALES[language.slice(0, 2).toLowerCase()] ?? "en-GB");

const key = (c: AzureServer): Record<string, string> => (c.apiKey ? { "ocp-apim-subscription-key": c.apiKey } : {});

async function call(url: string, init: RequestInit, timeoutMs = 60_000): Promise<Response> {
  let res: Response;
  try {
    res = await outboundFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new ProviderError(
      NAME,
      0,
      `the server could not be reached: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok)
    throw new ProviderError(
      NAME,
      res.status,
      (await res.text().catch(unreadBody("ai.azure-speech", ""))).slice(0, 300) || res.statusText,
    );
  return res;
}

/** The key opens the region: a token is issued (free). */
export async function checkAzure(c: AzureServer): Promise<void> {
  await call(
    azureHosts(c.endpoint).token,
    {
      method: "POST",
      headers: { ...key(c), "content-type": "application/x-www-form-urlencoded", "content-length": "0" },
    },
    15_000,
  );
}

interface RecognitionReply {
  RecognitionStatus?: string;
  DisplayText?: string;
  Offset?: number;
  Duration?: number;
  NBest?: {
    Display?: string;
    AccuracyScore?: number;
    FluencyScore?: number;
    CompletenessScore?: number;
    ProsodyScore?: number;
    PronScore?: number;
    PronunciationAssessment?: {
      AccuracyScore?: number;
      FluencyScore?: number;
      CompletenessScore?: number;
      ProsodyScore?: number;
      PronScore?: number;
    };
    Words?: {
      Word?: string;
      AccuracyScore?: number;
      ErrorType?: string;
      PronunciationAssessment?: { AccuracyScore?: number; ErrorType?: string };
      Phonemes?: { Phoneme?: string; AccuracyScore?: number; PronunciationAssessment?: { AccuracyScore?: number } }[];
    }[];
  }[];
}

/** Short audio (16 kHz mono WAV, up to a minute) to Azure's recognition, with an optional assessment header. */
async function recognise(c: AzureServer, audio: Buffer, locale: string, assess?: string): Promise<RecognitionReply> {
  const url = `${azureHosts(c.endpoint).stt}?language=${encodeURIComponent(locale)}&format=detailed`;
  const res = await call(url, {
    method: "POST",
    headers: {
      ...key(c),
      "content-type": "audio/wav; codecs=audio/pcm; samplerate=16000",
      accept: "application/json",
      ...(assess ? { "pronunciation-assessment": assess } : {}),
    },
    body: new Uint8Array(audio),
  });
  return (await res.json()) as RecognitionReply;
}

/** Seconds of 16 kHz 16-bit mono WAV. */
const wavSeconds = (audio: Buffer) => Math.max(0, audio.length - 44) / 32_000;

/** Speech recognition at Azure, as the other providers' (for dictation, the conversation mode, captions of short pieces). */
export class AzureTranscription {
  readonly name = "azure";
  constructor(private readonly c: AzureServer) {}

  async transcribe(audioPath: string, language: string): Promise<TranscriptSegment[]> {
    return (await this.transcribeTimed(audioPath, language)).segments;
  }

  async transcribeTimed(
    audioPath: string,
    language: string,
  ): Promise<{ segments: TranscriptSegment[]; seconds: number }> {
    const audio = await readFile(audioPath);
    const reply = await recognise(this.c, audio, azureLocale(language));
    const text = reply.NBest?.[0]?.Display ?? reply.DisplayText ?? "";
    const seconds = reply.Duration ? reply.Duration / 10_000_000 : wavSeconds(audio);
    const startMs = Math.round((reply.Offset ?? 0) / 10_000);
    return { segments: text ? [{ startMs, endMs: startMs + Math.round(seconds * 1000), text }] : [], seconds };
  }
}

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The locale of an Azure voice name (de-DE-KatjaNeural → de-DE). */
const voiceLocale = (voice: string) => /^([a-z]{2,3}-[A-Z]{2})-/.exec(voice)?.[1] ?? "en-GB";

/**
 * Reads a text with SSML: the voice, and a pace (`slow` for learners, ADR 0202). The text is plain;
 * pronunciation per word comes with the language courses.
 */
export async function azureSpeak(
  c: AzureServer & { voice: string | null },
  text: string,
  opts: { rate?: string } = {},
): Promise<{ audio: Buffer; contentType: string }> {
  const voice = c.voice ?? "en-GB-SoniaNeural";
  const body = escapeXml(text);
  const ssml =
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${voiceLocale(voice)}">` +
    `<voice name="${escapeXml(voice)}">${opts.rate ? `<prosody rate="${escapeXml(opts.rate)}">${body}</prosody>` : body}</voice></speak>`;
  const res = await call(azureHosts(c.endpoint).tts, {
    method: "POST",
    headers: {
      ...key(c),
      "content-type": "application/ssml+xml",
      "x-microsoft-outputformat": "audio-24khz-48kbitrate-mono-mp3",
      "user-agent": "academy",
    },
    body: ssml,
  });
  const audio = Buffer.from(await res.arrayBuffer());
  if (!audio.length) throw new ProviderError(NAME, 502, "the server answered without audio");
  return { audio, contentType: "audio/mpeg" };
}

/** Azure's voices as speakers, with their language. */
export async function azureVoices(c: AzureServer): Promise<AiVoiceOption[]> {
  const res = await call(azureHosts(c.endpoint).voices, { headers: key(c) }, 15_000);
  const list = (await res.json()) as {
    ShortName?: string;
    LocalName?: string;
    DisplayName?: string;
    Locale?: string;
  }[];
  return (Array.isArray(list) ? list : [])
    .filter((v) => v.ShortName)
    .map((v) => ({
      id: v.ShortName!,
      label: `${v.LocalName ?? v.DisplayName ?? v.ShortName} (${v.Locale ?? voiceLocale(v.ShortName!)})`,
      languages: [(v.Locale ?? voiceLocale(v.ShortName!)).slice(0, 2)],
    }));
}

/** Rounded score 0–100, or null where Azure gave none. */
const score = (v: number | undefined) => (typeof v === "number" ? Math.round(v) : null);

/**
 * How a sentence was pronounced against its text (ADR 0202): overall scores, each word with its
 * accuracy and kind of error, and its sounds where Azure gives them (IPA for en-US). Scores are
 * feedback for practice, never a grade.
 */
export async function azureAssess(
  c: AzureServer,
  audio: Buffer,
  referenceText: string,
  language: string,
): Promise<PronunciationResult & { seconds: number }> {
  const locale = azureLocale(language);
  const config = {
    ReferenceText: referenceText,
    GradingSystem: "HundredMark",
    Granularity: "Phoneme",
    Dimension: "Comprehensive",
    EnableMiscue: "True",
    ...(locale === "en-US" ? { EnableProsodyAssessment: "True", PhonemeAlphabet: "IPA" } : {}),
  };
  const reply = await recognise(c, audio, locale, Buffer.from(JSON.stringify(config), "utf8").toString("base64"));
  const best = reply.NBest?.[0];
  const pa = best?.PronunciationAssessment ?? best ?? {};
  const heard = best?.Display ?? reply.DisplayText ?? "";
  return {
    heard,
    understood: reply.RecognitionStatus === "Success" && !!heard,
    scores: {
      overall: score(pa.PronScore),
      accuracy: score(pa.AccuracyScore),
      fluency: score(pa.FluencyScore),
      completeness: score(pa.CompletenessScore),
      prosody: score(pa.ProsodyScore),
    },
    words: (best?.Words ?? []).map((w) => {
      const wa = w.PronunciationAssessment ?? w;
      const error = (wa.ErrorType ?? "None").toLowerCase();
      return {
        word: w.Word ?? "",
        accuracy: score(wa.AccuracyScore),
        error: (["omission", "insertion", "mispronunciation"].includes(error)
          ? error
          : "none") as PronunciationResult["words"][number]["error"],
        sounds: (w.Phonemes ?? []).map((p) => ({
          sound: p.Phoneme ?? "",
          accuracy: score(p.PronunciationAssessment?.AccuracyScore ?? p.AccuracyScore),
        })),
      };
    }),
    detail: "azure",
    seconds: reply.Duration ? reply.Duration / 10_000_000 : wavSeconds(audio),
  };
}
