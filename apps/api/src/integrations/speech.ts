// An organisation's speech recognition: its own provider, or the platform's where it may, with each use recorded.
import type { AiTranscriptionPurpose, AiVendor, SpeechRecognitionBy } from "@academy/contracts";
import type { Config } from "../config.js";
import type { Sql } from "../db/client.js";
import { checkTranscription, recordAudio, type AudioServed, type RoutedTranscription } from "../ai/audio.js";
import type { AiRouter } from "../ai/resolver.js";
import { WhisperHttpTranscription, type TranscriptionProvider } from "../media/transcription.js";
import { checkServerEndpoint } from "./http.js";
import { failedWith } from "../logging/ignored.js";

/** Where an organisation's speech recognition is when it names none: OpenAI. */
export const OPENAI_SPEECH_URL = "https://api.openai.com";
export const DEFAULT_SPEECH_MODEL = "whisper-1";

/** An organisation's own speech server must be public https (integrations/http.ts). */
export const checkSpeechEndpoint = (raw: string, config: Config) => checkServerEndpoint(raw, config, "speech");

/** Checks the server answers with this key and model, by transcribing a moment of silence. */
export async function checkSpeech(opts: { url: string; apiKey?: string; model: string }): Promise<void> {
  const mistral = /^https:\/\/api\.mistral\.ai/i.test(opts.url);
  await checkTranscription(
    new WhisperHttpTranscription({ ...opts, timeoutMs: 30_000, dialect: mistral ? "mistral" : "openai" }),
  );
}

const FEATURE: Record<AiTranscriptionPurpose, string> = {
  "transcription.media": "transcription_media",
  "transcription.live": "transcription_live",
  "transcription.dictation": "dictation",
  "transcription.dialog": "voice_heard",
  "transcription.realtime": "voice_realtime",
};

/**
 * Which speech recognition an organisation uses (ADR 0114): its providers' speech recognition
 * models (Admin → Integrations → AI), else the platform's (Admin console → AI, which took over the
 * server's own ASR_* settings), else none. Each call is recorded with its cost.
 */
export class SpeechResolver {
  constructor(private readonly deps: { sql: Sql; router: AiRouter; platform: TranscriptionProvider }) {}

  /**
   * The organisation's own speech recognition only, never the platform's (ADR 0399): its knowledge
   * sources are its data, heard by the provider it connected, on its account.
   */
  async ownFor(
    tenantId: string,
    purpose: AiTranscriptionPurpose = "transcription.media",
  ): Promise<RoutedTranscription | null> {
    return this.deps.router.transcriber(tenantId, purpose, (served: AudioServed) =>
      recordAudio(this.deps.sql, {
        tenantId,
        userId: null,
        feature: FEATURE[purpose],
        purpose,
        platform: false,
        served,
      }).catch(
        failedWith("ai.usage-record", "an AI use couldn't be recorded: its cost is missing from the usage", undefined, {
          fields: { tenantId },
        }),
      ),
    );
  }

  async forTenant(
    tenantId: string,
    purpose: AiTranscriptionPurpose = "transcription.media",
  ): Promise<TranscriptionProvider | null> {
    const record = (platform: boolean) => (served: AudioServed) =>
      recordAudio(this.deps.sql, {
        tenantId,
        userId: null,
        feature: FEATURE[purpose],
        purpose,
        platform,
        served,
      }).catch(
        failedWith("ai.usage-record", "an AI use couldn't be recorded: its cost is missing from the usage", undefined, {
          fields: { tenantId },
        }),
      );
    const own = await this.deps.router.transcriber(tenantId, purpose, record(false));
    if (own) return own;
    const platform = await this.deps.router.transcriber(null, purpose, record(true));
    if (platform) return platform;
    return this.deps.platform.name === "none" ? null : this.deps.platform;
  }

  /**
   * Who would hear a task's speech, in the order of `forTenant` (ADR 0318): the vendors of the
   * organisation's providers for it, else the platform's, else the server's own speech server
   * (named as an own server); null when none. For the notices of live captions and transcripts.
   */
  async heardBy(tenantId: string, purpose: AiTranscriptionPurpose): Promise<SpeechRecognitionBy | null> {
    const vendorsOf = (links: { vendor: AiVendor }[]) => [...new Set(links.map((l) => l.vendor))].sort();
    const own = await this.deps.router.audioLinks(tenantId, purpose);
    if (own.length) return { whose: "organisation", vendors: vendorsOf(own) };
    const platform = await this.deps.router.audioLinks(null, purpose);
    if (platform.length) return { whose: "platform", vendors: vendorsOf(platform) };
    return this.deps.platform.name === "none" ? null : { whose: "platform", vendors: ["compatible"] };
  }
}
