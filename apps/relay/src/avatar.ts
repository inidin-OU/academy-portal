import { randomUUID } from "node:crypto";
import { WebSocket, type RawData } from "ws";
import {
  RELAY_CLOSE,
  upstreamAllowed,
  type AvatarCredential,
  type ExtraHosts,
  type RelayClaim,
  type RelayCredential,
} from "@academy/relay-protocol";
import { translatorFor } from "./bridge.js";
import { sizeOf, Waiting, type Early } from "./buffer.js";
import type { Log } from "./server.js";

/**
 * A live avatar through our servers (ADR 0335): the live tutor of a course and the presenter of a
 * presentation. The browser sends only its microphone (PCM16, 24 kHz) and a few events to this node,
 * and watches the avatar in our own LiveKit room. The node holds two connections per session:
 *
 * - **OpenAI Realtime** (the session the API set up with the tutor's or presenter's instructions):
 *   it hears the person and answers with its voice, PCM16 at 24 kHz.
 * - **LiveAvatar, LITE mode**: the node starts the session the API made (its picture goes into our
 *   LiveKit room) and sends it that voice over the session's WebSocket for the lip-sync
 *   (`agent.speak`, `agent.speak_end`); when the person talks over it, `agent.interrupt` stops it.
 *
 * LiveAvatar never hears the person nor sees their address; OpenAI gets their voice from our node.
 * The browser can't have the avatar say any text of its own: only the opening, the model's answers
 * under the API's instructions, and a slide's script it names by its slide. Nothing said or heard
 * is kept or logged: only counts and durations.
 */

export interface AvatarDeps {
  client: WebSocket;
  claim: RelayClaim;
  credential: RelayCredential & { avatar: AvatarCredential };
  /** Messages the browser sent before the session was ready. */
  early: Early;
  log: Log;
  extraHosts?: ExtraHosts;
  insecure?: boolean;
  graceMs?: number;
  /** The node's own list of open sockets (closed on shutdown). */
  track(ws: WebSocket): void;
  untrack(ws: WebSocket): void;
  /** Hands the node the session's stop: the API's stop request ends it (ADR 0358). */
  running?(stop: (reason: string, code?: number) => void): void;
  /** Once, when the session ended: counts and durations only. */
  ended(reason: string, seconds: number, framesIn: number, framesOut: number): void;
  /** Tests: another fetch. */
  fetch?: typeof fetch;
}

/** Half a second of 24 kHz PCM16: what goes to the avatar per message (LiveAvatar suggests about a second, at most 1 MB). */
const CHUNK_BYTES = 24_000;
/** 24 kHz × 2 bytes. */
const BYTES_PER_MS = 48;
/** LiveAvatar ends a session after five quiet minutes. */
const KEEP_ALIVE_MS = 60_000;
const PING_MS = 25_000;
const MAX_PROVIDER_MESSAGE = 8 * 1024 * 1024;
const MAX_AVATAR_MESSAGE = 1024 * 1024;
const MAX_BUFFERED = 16 * 1024 * 1024;

/** What an answer of the avatar is: its opening, a slide's script, or an answer to the person. */
type Purpose = { kind: "opening" } | { kind: "say"; frame: string } | { kind: "answer" };

interface Utterance {
  /** The `event_id` of its first `agent.speak`: LiveAvatar's id of the utterance. */
  id: string;
  responseId: string;
  itemId: string | null;
  purpose: Purpose;
  first: boolean;
  sentBytes: number;
  startedAt: number | null;
}

const str = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.length > 0 && v.length <= max ? v : null;

/** The model says a text as it is: the opening, a slide's script. */
const verbatim = (text: string) =>
  `Say the following text aloud, word for word, in the language it is written in, and nothing else. Don't add, leave out or change anything.\n\n${text}`;

/** LiveAvatar's reason for a stop. */
const STOP_REASON: Record<string, string> = {
  time: "MAX_DURATION_REACHED",
  client_closed: "USER_CLOSED",
  stopped: "USER_CLOSED",
};

const view = (p: Purpose) => (p.kind === "say" ? { purpose: "say", frame: p.frame } : { purpose: p.kind });

export function avatarSession(d: AvatarDeps): void {
  const { client, claim, credential, log } = d;
  const avatarCfg = credential.avatar;
  const api = avatarCfg.api.replace(/\/$/, "");
  const doFetch = d.fetch ?? fetch;
  const openai = translatorFor("openai", credential);
  const started = Date.now();
  let framesIn = 0;
  let framesOut = 0;
  let finished = false;
  let brainReady = false;
  let avatarReady = false;
  let ready = false;
  let avatarWs: WebSocket | null = null;
  const queued = new Waiting<string>();

  // What is being said: the answer the model gives now, the utterance it goes into, and the one the avatar says.
  let response: { id: string; purpose: Purpose; done: boolean } | null = null;
  const dropped = new Set<string>();
  let pending = Buffer.alloc(0);
  let open: Utterance | null = null;
  let speaking: Utterance | null = null;
  const utterances = new Map<string, Utterance>();
  let itemId: string | null = null;

  const toClient = (event: Record<string, unknown>) => {
    if (client.readyState !== WebSocket.OPEN) return;
    if (client.bufferedAmount > MAX_BUFFERED) return finish("stalled", RELAY_CLOSE.busy);
    framesOut += 1;
    client.send(JSON.stringify(event));
  };

  let brain: WebSocket;
  try {
    brain = new WebSocket(credential.url, {
      headers: openai.headers,
      handshakeTimeout: 10_000,
      maxPayload: MAX_PROVIDER_MESSAGE,
      perMessageDeflate: false,
      followRedirects: false,
    });
  } catch (err) {
    // A connection that can't even be made: the session ends, and the node gives its counts back (ADR 0358).
    log.warn(
      { session: claim.id, provider: "openai", err: err instanceof Error ? err.message : String(err) },
      "relay: the provider's connection failed",
    );
    if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING)
      client.close(RELAY_CLOSE.upstream, "provider_failed");
    d.ended("provider_failed", 0, 0, 0);
    return;
  }
  d.track(brain);

  const sendBrain = (text: string) => {
    if (brain.readyState !== WebSocket.OPEN) return;
    if (brain.bufferedAmount > MAX_BUFFERED) return finish("stalled", RELAY_CLOSE.busy);
    brain.send(text);
  };
  const toBrain = (event: Record<string, unknown>) => {
    const text = JSON.stringify(event);
    if (!brainReady) {
      if (!queued.push(text, Buffer.byteLength(text))) finish("stalled", RELAY_CLOSE.busy);
      return;
    }
    sendBrain(text);
  };
  const toAvatar = (event: Record<string, unknown>) => {
    if (!avatarWs || avatarWs.readyState !== WebSocket.OPEN) return;
    if (avatarWs.bufferedAmount > MAX_BUFFERED) return finish("stalled", RELAY_CLOSE.busy);
    avatarWs.send(JSON.stringify(event));
  };

  /** LiveAvatar's session API with the session's own token: start and stop only. */
  const avatarCall = async (path: string, body?: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
    const res = await doFetch(`${api}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${avatarCfg.sessionToken}`,
        accept: "application/json",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`LiveAvatar answered ${res.status}`);
    const json = (await res.json().catch(() => null)) as { data?: unknown } | null;
    const data = json && typeof json === "object" && "data" in json ? json.data : json;
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  };

  // LiveAvatar's session API only on its own host (or one the operator added): else never called, not even to stop.
  const apiAllowed = upstreamAllowed("liveavatar", api, d.extraHosts, d.insecure, "http");

  const finish = (reason: string, code: number = RELAY_CLOSE.normal) => {
    if (finished) return;
    finished = true;
    clearTimeout(limit);
    clearInterval(ping);
    clearInterval(keepAlive);
    d.untrack(brain);
    if (avatarWs) d.untrack(avatarWs);
    if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING)
      client.close(code, reason.slice(0, 60));
    for (const ws of [brain, avatarWs]) {
      if (!ws) continue;
      if (ws.readyState === WebSocket.OPEN) ws.close(1000);
      else ws.terminate();
    }
    // The avatar stops at LiveAvatar too (and its billing): with the session's token, whatever ended it.
    if (apiAllowed)
      void avatarCall("/v1/sessions/stop", {
        session_id: avatarCfg.sessionId,
        reason: STOP_REASON[reason] ?? "SERVER_ERROR",
      }).catch((err: unknown) =>
        log.warn(
          { session: claim.id, err: err instanceof Error ? err.message : String(err) },
          "relay: the avatar's session was not stopped",
        ),
      );
    const seconds = (Date.now() - started) / 1000;
    d.ended(reason, seconds, framesIn, framesOut);
    log.info(
      { session: claim.id, provider: claim.provider, seconds: Math.round(seconds), framesIn, framesOut, reason },
      "relay: session ended",
    );
  };
  const limit = setTimeout(() => finish("time", RELAY_CLOSE.time), claim.maxSeconds * 1000 + (d.graceMs ?? 5000));
  d.running?.(finish);
  const ping = setInterval(() => {
    for (const ws of [client, brain, avatarWs]) if (ws?.readyState === WebSocket.OPEN) ws.ping();
  }, PING_MS);
  const keepAlive = setInterval(() => avatarReady && toAvatar({ type: "session.keep_alive" }), KEEP_ALIVE_MS);

  // ── The avatar's voice: the model's audio, in utterances ──────────────────────

  const sendChunk = (u: Utterance, audio: Buffer) => {
    toAvatar({ type: "agent.speak", event_id: u.first ? u.id : randomUUID(), audio: audio.toString("base64") });
    u.first = false;
    u.sentBytes += audio.length;
  };
  /** Seals the utterance being filled: what is left of its audio, then its end. */
  const seal = () => {
    const u = open;
    if (!u) return;
    if (pending.length) sendChunk(u, pending);
    pending = Buffer.alloc(0);
    if (!u.first) toAvatar({ type: "agent.speak_end" });
    else utterances.delete(u.id);
    open = null;
  };
  const append = (pcm: Buffer, responseId: string) => {
    if (dropped.has(responseId)) return;
    if (open && open.responseId !== responseId) seal();
    if (!open) {
      const purpose = response?.id === responseId ? response.purpose : { kind: "answer" as const };
      open = { id: randomUUID(), responseId, itemId, purpose, first: true, sentBytes: 0, startedAt: null };
      utterances.set(open.id, open);
    }
    pending = Buffer.concat([pending, pcm]);
    while (pending.length >= CHUNK_BYTES) {
      sendChunk(open, pending.subarray(0, CHUNK_BYTES));
      pending = pending.subarray(CHUNK_BYTES);
    }
  };

  /** Talked over, a new slide, or stopped: the avatar stops at once and the model learns how much was heard. */
  const interrupt = () => {
    if (response && !response.done) {
      toBrain({ type: "response.cancel" });
      dropped.add(response.id);
      response.done = true;
    }
    const heard = speaking;
    if (heard?.itemId && heard.startedAt !== null) {
      const ms = Math.round(Math.min(Date.now() - heard.startedAt, heard.sentBytes / BYTES_PER_MS));
      toBrain({
        type: "conversation.item.truncate",
        item_id: heard.itemId,
        content_index: 0,
        audio_end_ms: Math.max(0, ms),
      });
    }
    if (open || speaking || pending.length) toAvatar({ type: "agent.interrupt" });
    pending = Buffer.alloc(0);
    open = null;
    speaking = null;
  };

  /** The model says a text the API gave (the opening, a slide's script), as one answer marked by its purpose. */
  const say = (text: string, purpose: Purpose) => {
    const metadata: Record<string, string> =
      purpose.kind === "say" ? { academy: "say", frame: purpose.frame } : { academy: purpose.kind };
    toBrain({ type: "response.create", response: { instructions: verbatim(text), metadata } });
  };
  const purposeOf = (r: Record<string, unknown> | undefined): Purpose => {
    const m = (r?.metadata ?? null) as Record<string, unknown> | null;
    if (m?.academy === "opening") return { kind: "opening" };
    if (m?.academy === "say" && typeof m.frame === "string") return { kind: "say", frame: m.frame };
    return { kind: "answer" };
  };

  const maybeReady = () => {
    if (ready || !brainReady || !avatarReady || finished) return;
    ready = true;
    toClient({ type: "relay.ready" });
    for (const m of d.early.take()) fromClient(m.data, m.binary);
    // Its first words say that an AI speaks (ADR 0321).
    if (avatarCfg.opening) say(avatarCfg.opening, { kind: "opening" });
  };

  // ── The browser: its microphone and a few events ──────────────────────────────

  const scripts = avatarCfg.scripts ?? {};
  const fromClient = (data: RawData, binary: boolean) => {
    framesIn += 1;
    const buf = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
    if (binary) {
      if (buf.length === 0 || buf.length % 2) return;
      return toBrain({ type: "input_audio_buffer.append", audio: buf.toString("base64") });
    }
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(buf.toString("utf8")) as Record<string, unknown>;
    } catch {
      return finish("protocol", RELAY_CLOSE.protocol);
    }
    if (!event || typeof event !== "object") return;
    switch (event.type) {
      case "avatar.interrupt":
      case "response.cancel":
        return interrupt();
      case "avatar.say": {
        // A slide's script, named by its slide: never a text from the browser.
        const frame = str(event.frame, 100);
        const text = frame && Object.hasOwn(scripts, frame) ? scripts[frame]!.trim() : "";
        interrupt();
        if (!text) return toClient({ type: "avatar.speak_ended", purpose: "say", frame, empty: true });
        return say(text, { kind: "say", frame: frame! });
      }
      case "conversation.item.truncate":
        // The node knows what was heard; the browser doesn't truncate.
        return;
      default: {
        const out = openai.fromClient(event);
        if (out) toBrain(out);
      }
    }
  };
  client.removeAllListeners("message");
  client.on("message", (data, binary) => {
    if (!ready) {
      if (!d.early.push({ data, binary }, sizeOf(data))) finish("stalled", RELAY_CLOSE.busy);
      return;
    }
    fromClient(data, binary);
  });
  client.on("close", () => finish("client_closed"));

  // ── OpenAI Realtime ───────────────────────────────────────────────────────────

  brain.on("message", (data, binary) => {
    if (binary) return;
    let e: Record<string, unknown>;
    try {
      e = JSON.parse(String(data)) as Record<string, unknown>;
    } catch {
      return;
    }
    switch (e.type) {
      case "session.created":
        brainReady = true;
        for (const q of queued.take()) sendBrain(q);
        return maybeReady();
      case "response.created": {
        const r = (e.response ?? {}) as Record<string, unknown>;
        if (typeof r.id === "string") response = { id: r.id, purpose: purposeOf(r), done: false };
        return toClient({ type: "response.created", ...(response ? view(response.purpose) : {}) });
      }
      case "response.output_item.added": {
        const item = (e.item ?? {}) as Record<string, unknown>;
        if (typeof item.id === "string") itemId = item.id;
        if (open && !open.itemId) open.itemId = itemId;
        break;
      }
      case "response.output_audio.delta":
      case "response.audio.delta": {
        const delta = str(e.delta, 4_000_000);
        const rid = str(e.response_id, 200) ?? response?.id ?? "";
        if (delta) append(Buffer.from(delta, "base64"), rid);
        return;
      }
      case "response.output_audio.done":
      case "response.audio.done": {
        const rid = str(e.response_id, 200) ?? response?.id ?? "";
        if (open && open.responseId === rid) seal();
        break;
      }
      case "response.done": {
        const r = (e.response ?? {}) as Record<string, unknown>;
        if (response && r.id === response.id) response.done = true;
        if (open && open.responseId === r.id) seal();
        break;
      }
      case "input_audio_buffer.speech_started":
        // The person talks: the avatar stops (barge-in).
        interrupt();
        break;
      case "error": {
        const err = (e.error ?? {}) as Record<string, unknown>;
        // Our own cancel of an answer that had just ended.
        if (err.code === "response_cancel_not_active") return;
        break;
      }
    }
    const out = openai.fromProvider(e);
    // The model's voice goes to the avatar only; the browser hears it from our LiveKit room.
    if (out?.client && !Buffer.isBuffer(out.client)) toClient(out.client);
  });
  brain.on("unexpected-response", (_req, res) => {
    log.warn(
      { session: claim.id, provider: "openai", status: res.statusCode },
      "relay: the provider refused the session",
    );
    finish("provider_refused", RELAY_CLOSE.upstream);
  });
  brain.on("error", (err) => {
    log.warn({ session: claim.id, provider: "openai", err: err.message }, "relay: the provider's connection failed");
    finish("provider_failed", RELAY_CLOSE.upstream);
  });
  brain.on("close", () => finish("provider_closed", ready ? RELAY_CLOSE.normal : RELAY_CLOSE.upstream));

  // ── LiveAvatar ────────────────────────────────────────────────────────────────

  const onAvatar = (data: RawData, binary: boolean) => {
    if (binary) return;
    let e: Record<string, unknown>;
    try {
      e = JSON.parse(String(data)) as Record<string, unknown>;
    } catch {
      return;
    }
    const u = typeof e.source_event_id === "string" ? utterances.get(e.source_event_id) : undefined;
    switch (e.type) {
      case "session.state_updated":
        if (e.state === "connected" && !avatarReady) {
          avatarReady = true;
          maybeReady();
        } else if (e.state === "disconnected")
          finish("avatar_closed", ready ? RELAY_CLOSE.normal : RELAY_CLOSE.upstream);
        return;
      case "agent.speak_started":
        if (!u) return;
        u.startedAt = Date.now();
        speaking = u;
        return toClient({ type: "avatar.speak_started", ...view(u.purpose) });
      case "agent.speak_ended":
      case "agent.speak_interrupted":
        if (!u) return;
        utterances.delete(u.id);
        if (speaking === u) speaking = null;
        return toClient({
          type: e.type === "agent.speak_ended" ? "avatar.speak_ended" : "avatar.speak_interrupted",
          ...view(u.purpose),
        });
      case "error": {
        const err = (e.error ?? {}) as Record<string, unknown>;
        log.warn(
          { session: claim.id, provider: "liveavatar", error: str(err.type, 60) },
          "relay: the avatar reported an error",
        );
        return toClient({ type: "error", error: { type: str(err.type, 60) ?? "avatar_error", code: "avatar" } });
      }
      default:
        return;
    }
  };

  const startAvatar = async () => {
    if (!apiAllowed) {
      log.warn({ session: claim.id, provider: "liveavatar" }, "relay: the provider's host isn't allowed on this node");
      return finish("upstream_refused", RELAY_CLOSE.upstream);
    }
    // Started only now that the browser is here: an avatar nobody watches doesn't run.
    const startedSession = await avatarCall("/v1/sessions/start");
    if (finished) return;
    const wsUrl = str(startedSession?.ws_url, 2000);
    if (!wsUrl || !upstreamAllowed("liveavatar", wsUrl, d.extraHosts, d.insecure)) {
      log.warn({ session: claim.id, provider: "liveavatar" }, "relay: the avatar's server isn't allowed on this node");
      return finish("upstream_refused", RELAY_CLOSE.upstream);
    }
    const ws = new WebSocket(wsUrl, {
      handshakeTimeout: 10_000,
      maxPayload: MAX_AVATAR_MESSAGE,
      perMessageDeflate: false,
      followRedirects: false,
    });
    avatarWs = ws;
    d.track(ws);
    ws.on("message", onAvatar);
    ws.on("unexpected-response", (_req, res) => {
      log.warn(
        { session: claim.id, provider: "liveavatar", status: res.statusCode },
        "relay: the avatar's server refused the session",
      );
      finish("avatar_refused", RELAY_CLOSE.upstream);
    });
    ws.on("error", (err) => {
      log.warn(
        { session: claim.id, provider: "liveavatar", err: err.message },
        "relay: the avatar's connection failed",
      );
      finish("avatar_failed", RELAY_CLOSE.upstream);
    });
    ws.on("close", () => finish("avatar_closed", ready ? RELAY_CLOSE.normal : RELAY_CLOSE.upstream));
  };
  startAvatar().catch((err: unknown) => {
    log.warn(
      { session: claim.id, provider: "liveavatar", err: err instanceof Error ? err.message : String(err) },
      "relay: the avatar's session didn't start",
    );
    finish("avatar_refused", RELAY_CLOSE.upstream);
  });
}
