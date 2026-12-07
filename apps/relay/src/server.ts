import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import {
  RELAY_CLOSE,
  RELAY_PATH,
  RELAY_WEIGHT,
  readTicket,
  unseal,
  upstreamAllowed,
  type AvatarCredential,
  type ExtraHosts,
  type RelayClaim,
  type RelayCredential,
  type RelayStore,
} from "@academy/relay-protocol";
import { avatarSession } from "./avatar.js";
import { translatorFor } from "./bridge.js";
import { sizeOf, Waiting, type Early } from "./buffer.js";

export interface Log {
  info(o: object, msg: string): void;
  warn(o: object, msg: string): void;
  error(o: object, msg: string): void;
}

export interface RelayOptions {
  store: RelayStore;
  /** The node's id (after its first beat); null while it has none. */
  nodeId: () => string | null;
  /** The node's X25519 private key (base64 PKCS#8). */
  privateKey: string;
  /** Hosts beyond the providers' own, per provider (RELAY_PROVIDER_HOSTS). */
  extraHosts?: ExtraHosts;
  /** ws:// to the provider (tests only). */
  insecureUpstream?: boolean;
  /** Sessions at once on this node (a live avatar counts twice, RELAY_WEIGHT). */
  capacity: number;
  /** Sessions at once per person on this node. */
  maxPerUser?: number;
  /** How long a browser has to send its ticket. */
  ticketWaitMs?: number;
  /** Connections without a ticket yet, per address (the last X-Forwarded-For entry from our proxy). */
  maxWaitingPerAddress?: number;
  /** How often the node asks which of its sessions the API wants stopped (ADR 0358). */
  stopCheckMs?: number;
  /** Beyond a session's time: a few seconds of grace. */
  graceMs?: number;
  log: Log;
  /** Tests: the fetch LiveAvatar's session API is called with. */
  fetch?: typeof fetch;
}

/** Largest message from the browser: about two seconds of 24 kHz PCM16, or a short JSON event. */
const MAX_CLIENT_MESSAGE = 128 * 1024;
/** Largest message from the provider (an audio delta, a long transcript). */
const MAX_PROVIDER_MESSAGE = 8 * 1024 * 1024;
/** Bytes waiting towards either side: beyond, the session ends (a stalled peer). */
const MAX_BUFFERED = 16 * 1024 * 1024;
const PING_MS = 25_000;

/**
 * A relay node (ADR 0334): browsers connect here with a ticket, never to the provider. Per session
 * the node takes the row the API wrote (once), opens the credential sealed to it, connects to the
 * provider's endpoint named there (only an allowed host), and passes audio and the allowed events
 * both ways. Nothing said, heard or written is kept or logged: only ids, counts and durations.
 */
export function createRelay(opts: RelayOptions) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_MESSAGE, perMessageDeflate: false });
  const perUser = new Map<string, number>();
  const sockets = new Set<WebSocket>();
  /** Sessions taken with a ticket, by their weight (RELAY_WEIGHT): what the capacity and the heartbeat count (ADR 0358). */
  let active = 0;
  /** Connections still without a taken ticket, per address and in all. */
  const waitingBy = new Map<string, number>();
  let waiting = 0;
  /** The sessions running here, by id: how the API's stop request reaches them. */
  const running = new Map<string, (reason: string, code?: number) => void>();
  let closing = false;
  const maxPerUser = opts.maxPerUser ?? 3;
  const maxWaitingPerAddress = opts.maxWaitingPerAddress ?? 4;
  // Room for the browsers that are just sending their ticket; beyond it, a crowd of empty sockets is refused.
  const maxWaiting = Math.max(16, opts.capacity * 2);

  function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const path = (req.url ?? "").split("?")[0];
    if (path !== RELAY_PATH || closing) {
      socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      return;
    }
    const address = addressOf(req);
    if ((waitingBy.get(address) ?? 0) >= maxWaitingPerAddress || waiting >= maxWaiting) {
      socket.end("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n");
      return;
    }
    // Counted as waiting from here: the upgrade itself takes a moment.
    waiting += 1;
    waitingBy.set(address, (waitingBy.get(address) ?? 0) + 1);
    let stillWaiting = true;
    const settle = () => {
      if (!stillWaiting) return;
      stillWaiting = false;
      waiting -= 1;
      const n = (waitingBy.get(address) ?? 1) - 1;
      if (n > 0) waitingBy.set(address, n);
      else waitingBy.delete(address);
    };
    socket.once("close", settle);
    wss.handleUpgrade(req, socket, head, (client) => accept(client, settle));
  }

  /** `settle`: the socket no longer waits for its ticket (taken, refused or closed). */
  function accept(client: WebSocket, settle: () => void) {
    sockets.add(client);
    client.on("close", () => {
      settle();
      sockets.delete(client);
    });
    client.on("error", () => client.terminate());
    // A full node refuses before the ticket is used.
    if (active >= opts.capacity) {
      settle();
      return client.close(RELAY_CLOSE.busy, "node full");
    }
    const early: Early = new Waiting();
    let first = true;
    // No ticket in time: closed, its place given back at once, and cut off if it doesn't answer the close.
    const wait = setTimeout(() => {
      client.close(RELAY_CLOSE.protocol, "ticket expected");
      settle();
      setTimeout(() => client.terminate(), 1000).unref();
    }, opts.ticketWaitMs ?? 3000);
    client.on("message", (data, binary) => {
      if (!first) {
        // Beyond its count or its bytes, a browser that doesn't wait for the node is stopped.
        if (!early.push({ data, binary }, sizeOf(data))) client.close(RELAY_CLOSE.busy, "stalled");
        return;
      }
      first = false;
      clearTimeout(wait);
      void start(client, data, binary, early)
        .catch((err: unknown) => {
          opts.log.error({ err: err instanceof Error ? err.message : String(err) }, "relay: session failed to start");
          client.close(RELAY_CLOSE.upstream, "failed");
        })
        .finally(settle);
    });
    client.once("close", () => clearTimeout(wait));
  }

  async function start(client: WebSocket, data: RawData, binary: boolean, early: Early) {
    if (binary) return client.close(RELAY_CLOSE.protocol, "ticket expected");
    let ticket: unknown;
    try {
      ticket = (JSON.parse(String(data)) as { type?: unknown; ticket?: unknown }).ticket;
    } catch {
      return client.close(RELAY_CLOSE.protocol, "ticket expected");
    }
    const read = readTicket(ticket);
    const nodeId = opts.nodeId();
    if (!nodeId) return client.close(RELAY_CLOSE.shutdown, "node not registered");
    if (!read) return client.close(RELAY_CLOSE.ticket, "ticket not valid");
    const claim = await opts.store.claim(nodeId, read.sessionId, read.hash).catch((err: unknown) => {
      opts.log.error(
        { err: err instanceof Error ? err.message : String(err) },
        "relay: the database could not be asked",
      );
      return null;
    });
    if (!claim) return client.close(RELAY_CLOSE.ticket, "ticket not valid");
    if (client.readyState !== WebSocket.OPEN)
      return void opts.store.end(nodeId, claim.id, { seconds: 0, framesIn: 0, framesOut: 0, reason: "client_gone" });
    const end = (reason: string, seconds = 0, framesIn = 0, framesOut = 0) =>
      opts.store
        .end(nodeId, claim.id, { seconds, framesIn, framesOut, reason })
        .catch((err: unknown) =>
          opts.log.error(
            { err: err instanceof Error ? err.message : String(err), session: claim.id },
            "relay: end not recorded",
          ),
        );
    if ((perUser.get(claim.personId) ?? 0) >= maxPerUser) {
      await end("busy");
      return client.close(RELAY_CLOSE.busy, "too many sessions");
    }
    let credential: RelayCredential;
    try {
      credential = JSON.parse(unseal(opts.privateKey, claim.sealed, claim.id)) as RelayCredential;
    } catch {
      await end("credential");
      return client.close(RELAY_CLOSE.ticket, "ticket not valid");
    }
    // A live avatar's conversation is OpenAI Realtime's (ADR 0335): its endpoint is OpenAI's.
    const voiceProvider = claim.mode === "live_avatar" ? "openai" : claim.provider;
    const avatarOk =
      claim.mode !== "live_avatar" || (claim.provider === "liveavatar" && validAvatar(credential.avatar));
    if (
      typeof credential.url !== "string" ||
      typeof credential.secret !== "string" ||
      !avatarOk ||
      !upstreamAllowed(voiceProvider, credential.url, opts.extraHosts, opts.insecureUpstream)
    ) {
      opts.log.warn(
        { session: claim.id, provider: claim.provider },
        "relay: the provider's host isn't allowed on this node",
      );
      await end("upstream_refused");
      return client.close(RELAY_CLOSE.upstream, "provider not allowed");
    }
    // A heavier session takes more of the node: beyond its capacity, it isn't taken.
    const weight = RELAY_WEIGHT[claim.mode] ?? 1;
    if (active + weight > opts.capacity) {
      await end("busy");
      return client.close(RELAY_CLOSE.busy, "node full");
    }
    if (client.readyState !== WebSocket.OPEN) return void end("client_gone");
    active += weight;
    perUser.set(claim.personId, (perUser.get(claim.personId) ?? 0) + 1);
    // Given back once, however the session ends (also when its provider connection can't even be made).
    let held = true;
    const release = () => {
      if (!held) return;
      held = false;
      active -= weight;
      running.delete(claim.id);
      const n = (perUser.get(claim.personId) ?? 1) - 1;
      if (n > 0) perUser.set(claim.personId, n);
      else perUser.delete(claim.personId);
    };
    if (claim.mode === "live_avatar") {
      return avatarSession({
        client,
        claim,
        credential: credential as RelayCredential & { avatar: AvatarCredential },
        early,
        log: opts.log,
        extraHosts: opts.extraHosts,
        insecure: opts.insecureUpstream,
        graceMs: opts.graceMs,
        fetch: opts.fetch,
        track: (ws) => sockets.add(ws),
        untrack: (ws) => sockets.delete(ws),
        running: (stop) => running.set(claim.id, stop),
        ended: (reason, seconds, framesIn, framesOut) => {
          release();
          void end(reason, seconds, framesIn, framesOut);
        },
      });
    }
    bridge(client, claim, credential, early, end, release);
  }

  function bridge(
    client: WebSocket,
    claim: RelayClaim,
    credential: RelayCredential,
    early: Early,
    end: (reason: string, seconds?: number, i?: number, o?: number) => Promise<unknown>,
    release: () => void,
  ) {
    const t = translatorFor(claim.provider, credential);
    const started = Date.now();
    let framesIn = 0;
    let framesOut = 0;
    let ready = false;
    let finished = false;
    const queued = new Waiting<string>();
    let upstream: WebSocket;
    try {
      upstream = new WebSocket(credential.url, t.protocols, {
        headers: t.headers,
        handshakeTimeout: 10_000,
        maxPayload: MAX_PROVIDER_MESSAGE,
        perMessageDeflate: false,
        followRedirects: false,
      });
    } catch (err) {
      // A connection that can't even be made (a bad address or protocol): the session's counts are given back all the same.
      opts.log.warn(
        { session: claim.id, provider: claim.provider, err: err instanceof Error ? err.message : String(err) },
        "relay: the provider's connection failed",
      );
      release();
      void end("provider_failed");
      return client.close(RELAY_CLOSE.upstream, "provider_failed");
    }
    sockets.add(upstream);
    const finish = (reason: string, code: number = RELAY_CLOSE.normal) => {
      if (finished) return;
      finished = true;
      clearTimeout(limit);
      clearInterval(ping);
      sockets.delete(upstream);
      release();
      if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING)
        client.close(code, reason.slice(0, 60));
      if (upstream.readyState === WebSocket.OPEN) upstream.close(1000);
      else upstream.terminate();
      void end(reason, (Date.now() - started) / 1000, framesIn, framesOut);
      opts.log.info(
        {
          session: claim.id,
          provider: claim.provider,
          seconds: Math.round((Date.now() - started) / 1000),
          framesIn,
          framesOut,
          reason,
        },
        "relay: session ended",
      );
    };
    const limit = setTimeout(() => finish("time", RELAY_CLOSE.time), claim.maxSeconds * 1000 + (opts.graceMs ?? 5000));
    const ping = setInterval(() => {
      if (client.readyState === WebSocket.OPEN) client.ping();
      if (upstream.readyState === WebSocket.OPEN) upstream.ping();
    }, PING_MS);
    const toProvider = (event: Record<string, unknown>) => {
      if (!ready) {
        const text = JSON.stringify(event);
        if (!queued.push(text, Buffer.byteLength(text))) finish("stalled", RELAY_CLOSE.busy);
        return;
      }
      if (upstream.bufferedAmount > MAX_BUFFERED) return finish("stalled", RELAY_CLOSE.busy);
      upstream.send(JSON.stringify(event));
    };
    const fromClient = (data: RawData, binary: boolean) => {
      framesIn += 1;
      const buf = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
      if (binary) {
        // PCM16: whole samples only.
        if (buf.length === 0 || buf.length % 2) return;
        return toProvider(t.audio(buf));
      }
      let event: unknown;
      try {
        event = JSON.parse(buf.toString("utf8"));
      } catch {
        return finish("protocol", RELAY_CLOSE.protocol);
      }
      if (!event || typeof event !== "object") return;
      const out = t.fromClient(event as Record<string, unknown>);
      if (out) toProvider(out);
    };
    client.removeAllListeners("message");
    client.on("message", fromClient);
    client.on("close", () => finish("client_closed"));
    running.set(claim.id, finish);
    for (const m of early.take()) fromClient(m.data, m.binary);

    upstream.on("message", (data, binary) => {
      if (binary) return;
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(String(data)) as Record<string, unknown>;
      } catch {
        return;
      }
      const out = t.fromProvider(event);
      if (!out) return;
      if (out.provider && upstream.readyState === WebSocket.OPEN) upstream.send(JSON.stringify(out.provider));
      if (out.ready && !ready) {
        ready = true;
        for (const q of queued.take()) upstream.send(q);
        if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ type: "relay.ready" }));
      }
      if (out.client && client.readyState === WebSocket.OPEN) {
        if (client.bufferedAmount > MAX_BUFFERED) return finish("stalled", RELAY_CLOSE.busy);
        framesOut += 1;
        if (Buffer.isBuffer(out.client)) client.send(out.client, { binary: true });
        else client.send(JSON.stringify(out.client));
      }
    });
    upstream.on("unexpected-response", (_req, res) => {
      opts.log.warn(
        { session: claim.id, provider: claim.provider, status: res.statusCode },
        "relay: the provider refused the session",
      );
      finish("provider_refused", RELAY_CLOSE.upstream);
    });
    upstream.on("error", (err) => {
      opts.log.warn(
        { session: claim.id, provider: claim.provider, err: err.message },
        "relay: the provider's connection failed",
      );
      finish("provider_failed", RELAY_CLOSE.upstream);
    });
    upstream.on("close", () => finish("provider_closed", ready ? RELAY_CLOSE.normal : RELAY_CLOSE.upstream));
  }

  // The API asks a session to stop (a new start of the live tutor or presenter, their end routes): the
  // node looks every few seconds and ends it as at a normal end, LiveAvatar's session included (ADR 0358).
  let checking = false;
  const checkStops = async () => {
    const nodeId = opts.nodeId();
    if (checking || !nodeId || !running.size) return;
    checking = true;
    try {
      for (const id of await opts.store.stops(nodeId, [...running.keys()]))
        running.get(id)?.("stopped", RELAY_CLOSE.normal);
    } catch (err) {
      opts.log.error(
        { err: err instanceof Error ? err.message : String(err) },
        "relay: stop requests could not be read",
      );
    } finally {
      checking = false;
    }
  };
  const stopTimer = setInterval(() => void checkStops(), opts.stopCheckMs ?? 3000);
  stopTimer.unref();

  return {
    upgrade,
    /** Sessions taken with a ticket now, by weight; sockets still waiting for theirs don't count. */
    active: () => active,
    /** Sockets still without a taken ticket. */
    waiting: () => waiting,
    /** Ends every session (shutdown) and stops taking new ones. */
    async close() {
      closing = true;
      clearInterval(stopTimer);
      for (const s of sockets) {
        if (s.readyState === WebSocket.OPEN) s.close(RELAY_CLOSE.shutdown, "node shutting down");
        else s.terminate();
      }
      await new Promise<void>((r) => wss.close(() => r()));
    },
  };
}

/** A live avatar's credential: LiveAvatar's session, its token and texts, each in bounds. */
function validAvatar(a: AvatarCredential | undefined): a is AvatarCredential {
  if (!a || typeof a !== "object") return false;
  const text = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
  if (
    !text(a.api, 300) ||
    !text(a.sessionId, 100) ||
    !a.sessionId ||
    !text(a.sessionToken, 8000) ||
    !a.sessionToken ||
    !text(a.opening, 2000)
  )
    return false;
  if (a.scripts === undefined) return true;
  if (!a.scripts || typeof a.scripts !== "object" || Array.isArray(a.scripts)) return false;
  const entries = Object.entries(a.scripts);
  return entries.length <= 500 && entries.every(([k, v]) => k.length <= 100 && text(v, 20_000));
}

/**
 * Whom a connection comes from, for the limit on sockets without a ticket. The node listens on the
 * loopback address behind our nginx or Caddy, which append the address they saw to X-Forwarded-For:
 * its last entry is ours. Anything before it is what the browser sent and is ignored.
 */
export function addressOf(req: IncomingMessage): string {
  const peer = req.socket.remoteAddress ?? "";
  const loopback = peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1";
  const header = req.headers["x-forwarded-for"];
  const forwarded = (Array.isArray(header) ? header.join(",") : (header ?? ""))
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .at(-1);
  return (loopback && forwarded ? forwarded : peer).slice(0, 64);
}

/** The node's HTTP server: the WebSocket path only, and /health on the loopback address the proxy forwards to. */
export function relayServer(relay: ReturnType<typeof createRelay>): Server {
  const server = createServer((req, res) => {
    if (req.url === "/health" && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/plain" });
      return res.end("ok");
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });
  server.on("upgrade", relay.upgrade);
  return server;
}

export const portOf = (server: Server) => (server.address() as AddressInfo).port;
