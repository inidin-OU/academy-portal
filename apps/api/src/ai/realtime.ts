// Real-time speech sessions with the AI (ADR 0202, 0334): short-lived secrets minted on the server for the relay.
import { aiVendorOffers, type AiVendor } from "@academy/contracts";
import { outboundFetch, ProviderError } from "../integrations/http.js";
import { serverBase, VENDOR_NAMES } from "./connections.js";
import { unreadBody } from "../logging/ignored.js";

/**
 * Short-lived sessions for speaking with the AI in real time (ADR 0202). The key never leaves the
 * server: it mints a session secret that works for a few minutes. Since ADR 0334 the secret doesn't
 * reach the browser either: it goes sealed to one of our relay nodes (relay/sessions.ts), which
 * connects to the provider; the browser talks only to the node.
 *
 * - Speech-to-speech (`voice.agent`): OpenAI Realtime over its WebSocket API (24 kHz PCM16 both
 *   ways); the model hears and speaks itself.
 * - Real-time recognition (`transcription.realtime`): Mistral's realtime transcription over its
 *   WebSocket, the secret as subprotocol, 16 kHz PCM in; text comes as it is said.
 */

interface Server {
  vendor: AiVendor;
  endpoint: string | null;
  apiKey: string | null;
}

const v1 = (url: string) => {
  const base = url.replace(/\/$/, "");
  return base.endsWith("/v1") ? base : `${base}/v1`;
};

async function post<T>(c: Server, path: string, body: unknown, timeoutMs = 15_000): Promise<T> {
  const name = c.vendor === "compatible" ? new URL(serverBase(c)).host : VENDOR_NAMES[c.vendor];
  let res: Response;
  try {
    res = await outboundFetch(`${v1(serverBase(c))}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new ProviderError(
      name,
      0,
      `the server could not be reached: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok)
    throw new ProviderError(
      name,
      res.status,
      (await res.text().catch(unreadBody("ai.realtime", ""))).slice(0, 300) || res.statusText,
    );
  return (await res.json()) as T;
}

export interface RealtimeSecret {
  /** The session's secret (OpenAI `ek_…`, Mistral `rt_…`): for the relay node only, never the browser. */
  value: string;
  /** ISO time it stops working. */
  expiresAt: string;
  /** The provider's WebSocket endpoint the relay node connects to. */
  url: string;
  model: string;
}

/** The provider's WebSocket address: http(s) of the server's base becomes ws(s). */
const wsBase = (c: Server) => v1(serverBase(c)).replace(/^http/, "ws");

/**
 * A speech-to-speech session at OpenAI: the companion's instructions, the voice, and the transcript
 * of what the person says (to keep the conversation as text). A conversation in a language course
 * is heard in both languages (the practice language and the person's own); a turn ends when the
 * person has finished, not at the first short pause (semantic turn detection, patient), and the
 * microphone's noise is reduced as for a headset or laptop (ADR 0235).
 */
export async function mintVoiceAgent(
  c: Server & { model: string },
  session: { instructions: string; voice: string | null; language: string; languages?: string[]; seconds: number },
): Promise<RealtimeSecret> {
  const languages = [
    ...new Set((session.languages?.length ? session.languages : [session.language]).map((l) => l.slice(0, 2))),
  ];
  const reply = await post<{ value?: string; expires_at?: number }>(c, "/realtime/client_secrets", {
    expires_after: { anchor: "created_at", seconds: Math.max(10, Math.min(7200, Math.round(session.seconds))) },
    session: {
      type: "realtime",
      model: c.model,
      instructions: session.instructions,
      audio: {
        input: {
          transcription: {
            model: "gpt-transcribe",
            ...(languages.length > 1 ? { languages } : { language: languages[0] }),
          },
          turn_detection: { type: "semantic_vad", eagerness: "low" },
          noise_reduction: { type: "near_field" },
          // Through the relay (ADR 0334): raw 24 kHz PCM16 over the WebSocket, both ways.
          format: { type: "audio/pcm", rate: 24000 },
        },
        output: { voice: session.voice ?? "marin", format: { type: "audio/pcm", rate: 24000 } },
      },
    },
  });
  if (!reply.value) throw new ProviderError(VENDOR_NAMES.openai, 502, "the server answered without a client secret");
  return {
    value: reply.value,
    expiresAt: new Date((reply.expires_at ?? Date.now() / 1000 + session.seconds) * 1000).toISOString(),
    url: `${wsBase(c)}/realtime?model=${encodeURIComponent(c.model)}`,
    model: c.model,
  };
}

/** A speech-to-speech model answers with this key: a session of ten seconds is minted (it costs nothing until used). */
export async function checkRealtime(c: Server & { model: string }): Promise<void> {
  if (!aiVendorOffers(c.vendor, "voice"))
    throw new ProviderError(VENDOR_NAMES[c.vendor], 400, "speech-to-speech comes from OpenAI Realtime");
  await mintVoiceAgent(c, { instructions: "Check.", voice: null, language: "en", seconds: 10 });
}

/** A real-time recognition session at Mistral, for one turn or a few minutes. */
export async function mintRealtimeTranscription(
  c: Server & { model: string },
  seconds: number,
): Promise<RealtimeSecret> {
  const reply = await post<{ expires_at?: string; client_secret?: { value?: string; expires_at?: string } }>(
    c,
    "/client/sessions",
    {
      purpose: "realtime",
      model: c.model,
      ttl_seconds: Math.max(30, Math.min(900, Math.round(seconds))),
    },
  );
  const value = reply.client_secret?.value;
  if (!value) throw new ProviderError(VENDOR_NAMES.mistral, 502, "the server answered without a client session");
  return {
    value,
    expiresAt:
      reply.client_secret?.expires_at ?? reply.expires_at ?? new Date(Date.now() + seconds * 1000).toISOString(),
    url: `${wsBase(c)}/audio/transcriptions/realtime?model=${encodeURIComponent(c.model)}`,
    model: c.model,
  };
}
