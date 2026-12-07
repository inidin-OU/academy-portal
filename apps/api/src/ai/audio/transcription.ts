/** Speech recognition: a client per vendor, the key check with silence, and the routing over a task's providers. */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiVendor, TranscriptSegment } from "@academy/contracts";
import { ProviderError } from "../../integrations/http.js";
import { WhisperHttpTranscription, type TranscriptionProvider } from "../../media/transcription.js";
import { AzureTranscription } from "../azure-speech.js";
import { ElevenTranscription } from "../elevenlabs.js";
import { serverBase, type ChainLink } from "../connections.js";
import { gaveUp } from "../fell-back.js";
import type { OnOutage } from "../outages.js";
import type { FellBack } from "../provider.js";
import { fallbackCode, type Breaker } from "../routed.js";
import { served, type AudioServed } from "./common.js";

/** Speech recognition that also says how long the audio was (for the cost). */
export type TimedTranscription = Pick<WhisperHttpTranscription, "transcribe" | "transcribeTimed">;

/** The speech recognition client for a provider: Azure and ElevenLabs their own, the others Whisper's API. */
export function transcriptionClient(c: {
  vendor: AiVendor;
  endpoint: string | null;
  apiKey: string | null;
  model: string;
}): TimedTranscription {
  if (c.vendor === "azure") return new AzureTranscription(c);
  if (c.vendor === "elevenlabs") return new ElevenTranscription(c);
  return new WhisperHttpTranscription({
    url: serverBase(c),
    apiKey: c.apiKey ?? undefined,
    model: c.model,
    dialect: c.vendor === "mistral" ? "mistral" : "openai",
  });
}

/** Half a second of silence as WAV: enough to check a speech server answers and accepts the key. */
export function silence(): Buffer {
  const samples = 8000;
  const b = Buffer.alloc(44 + samples * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + samples * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(samples * 2, 40);
  return b;
}

/** Checks the server answers with this key and model, by transcribing a moment of silence. */
export async function checkTranscription(client: TimedTranscription, provider = "Speech recognition"): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "speech-check-"));
  const file = join(dir, "silence.wav");
  try {
    await writeFile(file, silence());
    await client.transcribe(file, "en");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = Number(/transcription failed: (\d{3})/.exec(message)?.[1] ?? 0);
    throw new ProviderError(
      provider,
      status,
      status ? message.replace(/^transcription failed: /, "") : `the server could not be reached: ${message}`,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * A task's speech recognition behind one provider: the first that is neither paused nor over its
 * budget transcribes; when it fails, the next steps in.
 */
export class RoutedTranscription implements TranscriptionProvider {
  readonly name = "routed";

  constructor(
    private readonly links: ChainLink[],
    private readonly breaker: Breaker,
    private readonly onServed?: (s: AudioServed) => void | Promise<void>,
    /** Every provider failed (ADR 0547): only the platform's chains report it. */
    private readonly onOutage?: OnOutage,
  ) {}

  async transcribe(audioPath: string, language: string): Promise<TranscriptSegment[]> {
    return (await this.heard(audioPath, language)).segments;
  }

  /** The segments and the language the text came back in, when the provider says (null: it doesn't). */
  async heard(
    audioPath: string,
    language: string,
  ): Promise<{ segments: TranscriptSegment[]; language: string | null }> {
    const ready = this.links.filter((l) => !l.overBudget && !this.breaker.paused(l.modelId));
    let last: unknown;
    const fellBack: FellBack[] = [];
    for (const link of [...ready, ...this.links.filter((l) => !ready.includes(l))]) {
      try {
        const {
          segments,
          seconds,
          language: came,
        } = await transcriptionClient(link).transcribeTimed(audioPath, language);
        await this.onServed?.(
          served(link, link.inputPrice === null ? null : (seconds / 60) * link.inputPrice, { seconds }, fellBack),
        );
        return { segments, language: came ?? null };
      } catch (err) {
        const status = Number(/transcription failed: (\d{3})/.exec(err instanceof Error ? err.message : "")?.[1] ?? 0);
        this.breaker.trip(link.modelId, { status });
        fellBack.push(gaveUp(link, fallbackCode(status ? { status } : err), err));
        last = err;
      }
    }
    this.onOutage?.("transcription", fellBack);
    throw last;
  }
}
