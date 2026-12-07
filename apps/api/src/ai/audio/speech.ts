/** Speech output at one provider: the request per vendor, how a language is to sound, and the mark on what leaves. */
import type { AiVendor } from "@academy/contracts";
import { ProviderError, outboundFetch } from "../../integrations/http.js";
import { markAiMedia, type ContentCredentialsConfig } from "../../media/provenance.js";
import { azureSpeak } from "../azure-speech.js";
import { elevenSpeak } from "../elevenlabs.js";
import { serverBase, VENDOR_NAMES } from "../connections.js";
import { auth, v1 } from "./common.js";

/** OpenAI's voices: its API has no list of them. */
export const OPENAI_VOICES = [
  "alloy",
  "ash",
  "ballad",
  "cedar",
  "coral",
  "echo",
  "fable",
  "marin",
  "nova",
  "onyx",
  "sage",
  "shimmer",
  "verse",
];

/** Audio a provider read, with its media type. */
export interface SpokenAudio {
  audio: Buffer;
  contentType: string;
}

/**
 * Speech from a chain of providers, with the one that actually read it: the first may have been paused,
 * over budget or without the language.
 */
export interface RoutedAudio extends SpokenAudio {
  by: { connectionId: string; vendor: AiVendor; model: string; voice: string | null };
}

/**
 * Speech a model made, as it leaves the portal (Art. 50 (2) AI Act, ADR 0317): with the Content
 * Credentials it came with, else the portal's own where they are set up, naming the provider, model
 * and voice that really spoke (ADR 0295). In production, speech that can't be signed isn't given out.
 */
export async function markedSpeech(
  config: ContentCredentialsConfig,
  spoken: RoutedAudio,
  kind: "lessonAudio" | "narration" | "readAloud",
): Promise<Buffer> {
  const by = spoken.by;
  return (
    await markAiMedia(config, spoken.audio, {
      generator: `${VENDOR_NAMES[by.vendor]} ${by.model}${by.voice ? ` (${by.voice})` : ""}`,
      kind,
    })
  ).data;
}

/** OpenAI's speech models that take instructions on how to speak (the older tts-1 models don't). */
const TAKES_INSTRUCTIONS = /^gpt-.*tts/i;

/**
 * How a text in this language is to sound (ADR 0219): its native pronunciation, so a language
 * learner never hears a sentence with another language's accent.
 */
export function pronunciation(language: string): string {
  let name = language;
  try {
    name = new Intl.DisplayNames(["en"], { type: "language" }).of(language.slice(0, 2)) ?? language;
  } catch {
    // An unknown code is named as it is.
  }
  return `The text is in ${name}. Speak it as a native ${name} speaker with clear, standard ${name} pronunciation, never with a foreign accent.`;
}

/**
 * Reads a text aloud: OpenAI and own servers answer with the audio itself, Mistral with it in base64.
 * `language`: the text's language; models that take instructions are told to speak it natively.
 */
export async function speak(
  c: { vendor: AiVendor; endpoint: string | null; apiKey: string | null; model: string; voice: string | null },
  text: string,
  language?: string,
): Promise<SpokenAudio> {
  if (c.vendor === "azure") return azureSpeak(c, text);
  if (c.vendor === "elevenlabs") return elevenSpeak(c, text, language);
  const provider = c.vendor === "compatible" ? new URL(serverBase(c)).host : VENDOR_NAMES[c.vendor];
  const mistral = c.vendor === "mistral";
  const instructions = language && TAKES_INSTRUCTIONS.test(c.model) ? { instructions: pronunciation(language) } : {};
  const body = mistral
    ? { model: c.model, input: text, response_format: "mp3", ...(c.voice ? { voice_id: c.voice } : {}) }
    : { model: c.model, input: text, response_format: "mp3", voice: c.voice ?? OPENAI_VOICES[0], ...instructions };
  let res: Response;
  try {
    res = await outboundFetch(`${v1(serverBase(c))}/audio/speech`, {
      method: "POST",
      headers: { "content-type": "application/json", ...auth(c.apiKey) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (err) {
    throw new ProviderError(
      provider,
      0,
      `the server could not be reached: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok) throw new ProviderError(provider, res.status, (await res.text()).slice(0, 300) || res.statusText);
  const type = res.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const reply = (await res.json()) as { audio_data?: unknown };
    if (typeof reply.audio_data !== "string" || !reply.audio_data)
      throw new ProviderError(provider, 502, "the server answered without audio");
    return { audio: Buffer.from(reply.audio_data, "base64"), contentType: "audio/mpeg" };
  }
  const audio = Buffer.from(await res.arrayBuffer());
  if (!audio.length) throw new ProviderError(provider, 502, "the server answered without audio");
  return { audio, contentType: type.startsWith("audio/") ? type.split(";")[0]! : "audio/mpeg" };
}
