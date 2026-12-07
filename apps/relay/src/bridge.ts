import type { RelayCredential, RelayProvider } from "@academy/relay-protocol";

/**
 * What goes between the browser and the provider (ADR 0334). The browser sends audio as binary
 * frames (PCM16 little-endian, mono: 24 kHz for OpenAI, 16 kHz for Mistral) and a few JSON events;
 * the provider's events go back as JSON, the model's audio as binary frames. Only the events below
 * pass, each with only the fields the conversation mode reads: the browser can't change the
 * session the API set up (its instructions, model, voice), and the provider's session details
 * (the instructions hold the person's profile and memory) don't go back.
 */
export interface Translator {
  /** The provider's WebSocket handshake. */
  protocols?: string[];
  headers?: Record<string, string>;
  /** The provider's JSON event → what the browser gets (JSON or audio), and what to send the provider back; null drops it. */
  fromProvider(
    event: Record<string, unknown>,
  ): { client?: Record<string, unknown> | Buffer; provider?: Record<string, unknown>; ready?: boolean } | null;
  /** A binary frame of the browser's audio → the provider's event. */
  audio(pcm: Buffer): Record<string, unknown>;
  /** A JSON event of the browser → the provider's event; null drops it. */
  fromClient(event: Record<string, unknown>): Record<string, unknown> | null;
}

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.length <= max ? v : null);
const int = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1e9 ? v : null;
const pick = (o: unknown, keys: string[]): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  if (o && typeof o === "object") for (const k of keys) if (k in o) out[k] = (o as Record<string, unknown>)[k];
  return out;
};
const errorOf = (e: Record<string, unknown>) => ({ type: "error", error: pick(e.error, ["type", "code", "message"]) });

/** OpenAI Realtime over its WebSocket API, with the session's client secret. */
function openai(c: RelayCredential): Translator {
  return {
    headers: { authorization: `Bearer ${c.secret}` },
    fromProvider(e) {
      switch (e.type) {
        case "session.created":
          return { ready: true };
        case "response.output_audio.delta":
        case "response.audio.delta": {
          const delta = str(e.delta, 4_000_000);
          return delta ? { client: Buffer.from(delta, "base64") } : null;
        }
        case "input_audio_buffer.speech_started":
          return { client: { type: e.type, ...pick(e, ["item_id", "audio_start_ms"]) } };
        case "input_audio_buffer.speech_stopped":
          return { client: { type: e.type, ...pick(e, ["item_id", "audio_end_ms"]) } };
        case "conversation.item.input_audio_transcription.completed":
          return { client: { type: e.type, ...pick(e, ["item_id", "transcript"]) } };
        case "response.created":
          return { client: { type: e.type } };
        case "response.output_item.added":
          return { client: { type: e.type, item: pick(e.item, ["id", "type", "role"]) } };
        case "response.output_audio.done":
          return { client: { type: e.type, ...pick(e, ["item_id"]) } };
        case "response.output_audio_transcript.done":
          return { client: { type: e.type, ...pick(e, ["item_id", "transcript"]) } };
        case "response.done":
          return { client: { type: e.type, response: pick(e.response, ["status"]) } };
        case "error":
          return { client: errorOf(e) };
        default:
          return null;
      }
    },
    audio: (pcm) => ({ type: "input_audio_buffer.append", audio: pcm.toString("base64") }),
    fromClient(e) {
      switch (e.type) {
        // Without parameters: a response with other instructions would change the session.
        case "response.create":
        case "response.cancel":
        case "input_audio_buffer.clear":
          return { type: e.type };
        case "conversation.item.create": {
          // Only something the person says in writing (a practice's opening line).
          const item = e.item as { type?: unknown; role?: unknown; content?: unknown } | undefined;
          const content = Array.isArray(item?.content) ? item.content : [];
          const text =
            content.length === 1 ? str((content[0] as { type?: unknown; text?: unknown })?.text, 4000) : null;
          if (
            item?.type !== "message" ||
            item.role !== "user" ||
            (content[0] as { type?: unknown })?.type !== "input_text" ||
            !text
          )
            return null;
          return { type: e.type, item: { type: "message", role: "user", content: [{ type: "input_text", text }] } };
        }
        case "conversation.item.truncate": {
          const itemId = str(e.item_id, 100);
          const ms = int(e.audio_end_ms);
          return itemId && ms !== null ? { type: e.type, item_id: itemId, content_index: 0, audio_end_ms: ms } : null;
        }
        default:
          return null;
      }
    },
  };
}

/** Mistral's real-time recognition, with the client session's secret as subprotocol. */
function mistral(c: RelayCredential): Translator {
  return {
    protocols: ["realtime", c.secret],
    fromProvider(e) {
      switch (e.type) {
        case "session.created":
          // The audio format and language come from here, not from the browser.
          return {
            provider: {
              type: "session.update",
              session: {
                audio_format: { encoding: "pcm_s16le", sample_rate: 16000 },
                ...(c.language ? { language: c.language } : {}),
              },
            },
            ready: true,
          };
        case "transcription.text.delta":
        case "transcription.done":
          return { client: { type: e.type, ...pick(e, ["text"]) } };
        case "error":
          return { client: errorOf(e) };
        default:
          return null;
      }
    },
    audio: (pcm) => ({ type: "input_audio.append", audio: pcm.toString("base64") }),
    fromClient: (e) => (e.type === "input_audio.end" ? { type: "input_audio.end" } : null),
  };
}

export function translatorFor(provider: RelayProvider, credential: RelayCredential): Translator {
  return provider === "openai" ? openai(credential) : mistral(credential);
}
