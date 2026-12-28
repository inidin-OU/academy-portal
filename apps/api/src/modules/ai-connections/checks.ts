/**
 * The checks every model goes through with its vendor before anything is stored. Their own part,
 * because every vendor and kind of model is asked in its own way.
 */
import {
  aiModelRoles,
  aiRoleKind,
  aiVendorOffers,
  speechOnly,
  mistralReadsNewerVoices,
  type AiModelRole,
} from "@academy/contracts";
import { VENDOR_NAMES } from "../../ai/connections.js";
import type { Effort } from "../../ai/anthropic.js";
import { checkSpeechOutput, checkTranscription, listVoices, transcriptionClient } from "../../ai/audio.js";
import { checkAzure } from "../../ai/azure-speech.js";
import { checkElevenLabs } from "../../ai/elevenlabs.js";
import { checkRealtime } from "../../ai/realtime.js";
import { checkLlm } from "../../ai/resolver.js";
import { HttpError } from "../../errors.js";
import { checkEmbeddings } from "../../integrations/embeddings.js";
import { providerFailure } from "../../integrations/http.js";
import { embeddingsUrl, type Server } from "./shared.js";
import { warnIgnored } from "../../logging/ignored.js";

/** A speech output model reads one word, with the voice it is to read with. */
async function checkSpeech(c: Server, apiKey: string | null, model: string, voice: string | null): Promise<void> {
  // OpenAI and Mistral have a voice of their own to fall back on (Mistral: English, neutral); an own server needs
  // one named.
  if (!voice && (c.vendor === "compatible" || speechOnly(c.vendor)))
    throw new HttpError(400, "validation_failed", "voice: choose the voice it reads with");
  // Mistral's older speech models read only its older voices ("voice is not supported for speech v1").
  if (c.vendor === "mistral" && voice && mistralReadsNewerVoices(model) === false) {
    const newer = (
      await listVoices({ ...c, apiKey }).catch(
        warnIgnored(
          "ai.voices-list",
          "Mistral's voice list couldn't be read: the check takes the model's own voices",
          null,
        ),
      )
    )?.voices.find((v) => v.id === voice && !v.moods?.length);
    if (newer)
      throw new HttpError(
        400,
        "voice_needs_newer_model",
        `${model} reads only Mistral's older voices; ${newer.label ?? voice} needs Voxtral TTS 3 (voxtral-mini-tts-3-0)`,
      );
  }
  await checkSpeechOutput({ ...c, apiKey, model, voice });
}

/**
 * The model checks of one side: language models are asked with the side's default effort, read
 * from `deps` at every check.
 */
export function modelChecks(deps: { effort: Effort }) {
  /**
   * One tiny request with the key: the model answers. For embeddings, also what the vectors are
   * like; speech recognition transcribes a moment of silence, speech output reads one word.
   */
  async function check(
    c: Server,
    apiKey: string | null,
    role: AiModelRole,
    model: string,
    voice: string | null,
  ): Promise<string | null> {
    const kind = aiRoleKind(role);
    if (kind === "chat") {
      if (speechOnly(c.vendor))
        throw new HttpError(
          400,
          "validation_failed",
          `models.${role}: ${VENDOR_NAMES[c.vendor]} offers no language models`,
        );
      await checkLlm({
        vendor: c.vendor,
        apiKey: apiKey ?? undefined,
        model,
        baseUrl: c.endpoint ?? undefined,
        effort: deps.effort,
      });
      return null;
    }
    if (!aiVendorOffers(c.vendor, kind)) {
      throw new HttpError(
        400,
        "validation_failed",
        `models.${role}: ${VENDOR_NAMES[c.vendor]} offers no ${kind === "embeddings" ? "embeddings" : "speech models"} here`,
      );
    }
    // Azure's services all open with the region's key (ADR 0202).
    if (c.vendor === "azure" && kind !== "speech") {
      await checkAzure({ endpoint: c.endpoint, apiKey });
      return null;
    }
    // ElevenLabs' recognition opens with the account's key: its list of models is read (ADR 0436).
    if (c.vendor === "elevenlabs" && kind === "transcription") {
      await checkElevenLabs({ endpoint: c.endpoint, apiKey });
      return null;
    }
    if (kind === "transcription") {
      await checkTranscription(transcriptionClient({ ...c, apiKey, model }), VENDOR_NAMES[c.vendor]);
      return null;
    }
    if (kind === "voice") {
      await checkRealtime({ ...c, apiKey, model });
      return null;
    }
    if (kind === "speech") {
      await checkSpeech(c, apiKey, model, voice);
      return null;
    }
    const dims = await checkEmbeddings({ url: embeddingsUrl(c), apiKey: apiKey ?? undefined, model });
    return `${new URL(embeddingsUrl(c)).host} · ${dims}`;
  }

  /** Checks every model given; the first failure says which role it was. */
  async function checkAll(
    c: Server,
    apiKey: string | null,
    chosen: Partial<Record<AiModelRole, string>>,
    voice: string | null = null,
  ): Promise<string | null> {
    let accountName: string | null = null;
    for (const role of aiModelRoles) {
      const model = chosen[role];
      if (!model) continue;
      try {
        accountName = (await check(c, apiKey, role, model, voice)) ?? accountName;
      } catch (err) {
        const failure = providerFailure(err);
        if (failure instanceof HttpError) failure.message = `${role}: ${failure.message}`;
        throw failure;
      }
    }
    return accountName;
  }

  return checkAll;
}
