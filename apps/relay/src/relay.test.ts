import { randomUUID } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import {
  newTicket,
  nodeKeyPair,
  RELAY_CLOSE,
  RELAY_PATH,
  seal,
  type RelayClaim,
  type RelayEnd,
  type RelayProvider,
  type RelayStore,
} from "@academy/relay-protocol";
import { addressOf, createRelay, portOf, relayServer } from "./server.js";
import { MAX_WAITING_BYTES, Waiting } from "./buffer.js";

const quiet = { info: () => {}, warn: () => {}, error: () => {} };
const key = nodeKeyPair();
const NODE = randomUUID();

/** The database's side, in memory: the same rules as pgRelayStore's claim (node, hash, time, once). */
interface Row extends RelayClaim {
  nodeId: string;
  hash: string | null;
  connectBy: number;
  taken: boolean;
  end?: RelayEnd;
  /** The API asked it to stop (stop_requested_at). */
  stop?: boolean;
}
const rows = new Map<string, Row>();
const store: RelayStore = {
  beat: async () => NODE,
  claim: async (nodeId, id, hash) => {
    const r = rows.get(id);
    if (!r || r.nodeId !== nodeId || r.hash !== hash || r.taken || r.connectBy < Date.now()) return null;
    r.taken = true;
    const sealed = r.sealed;
    r.hash = null;
    r.sealed = "";
    return {
      id: r.id,
      tenantId: r.tenantId,
      userId: r.userId,
      personId: r.personId,
      provider: r.provider,
      mode: r.mode,
      maxSeconds: r.maxSeconds,
      sealed,
    };
  },
  end: async (_node, id, e) => {
    const r = rows.get(id);
    if (r && !r.end) r.end = e;
  },
  stops: async (_node, ids) => ids.filter((id) => rows.get(id)?.stop && !rows.get(id)!.end),
};

/** What the API does: a row with the credential sealed to the node, and the browser's ticket. */
function session(
  provider: RelayProvider,
  url: string,
  o: {
    node?: string;
    user?: string;
    person?: string;
    connectBy?: number;
    maxSeconds?: number;
    publicKey?: string;
    language?: string;
    secret?: string;
  } = {},
) {
  const id = randomUUID();
  const { ticket, hash } = newTicket(id);
  const secret = o.secret ?? (provider === "openai" ? "ek_relay_test" : "rt_relay_test");
  rows.set(id, {
    id,
    nodeId: o.node ?? NODE,
    tenantId: null,
    userId: o.user ?? randomUUID(),
    personId: o.person ?? o.user ?? randomUUID(),
    provider,
    mode: provider === "openai" ? "live_conversation" : "live_transcription",
    maxSeconds: o.maxSeconds ?? 60,
    hash,
    sealed: seal(o.publicKey ?? key.publicKey, JSON.stringify({ url, secret, language: o.language }), id),
    connectBy: o.connectBy ?? Date.now() + 60_000,
    taken: false,
  });
  return { id, ticket };
}

/** A fake provider: records what it got, answers like OpenAI Realtime or Mistral. */
function fakeProvider(kind: RelayProvider) {
  const got: Record<string, unknown>[] = [];
  const handshakes: IncomingMessage[] = [];
  const wss = new WebSocketServer({ port: 0, handleProtocols: (p) => (p.has("realtime") ? "realtime" : false) });
  wss.on("connection", (ws, req) => {
    handshakes.push(req);
    ws.send(
      JSON.stringify({
        type: "session.created",
        session: { instructions: "secret instructions with the person's memory" },
      }),
    );
    ws.on("message", (data) => {
      const e = JSON.parse(String(data)) as Record<string, unknown>;
      got.push(e);
      if (kind === "openai" && e.type === "input_audio_buffer.append") {
        ws.send(
          JSON.stringify({
            type: "input_audio_buffer.speech_started",
            item_id: "item_1",
            audio_start_ms: 10,
            extra: "dropped",
          }),
        );
        ws.send(JSON.stringify({ type: "session.updated", session: { instructions: "secret again" } }));
        ws.send(
          JSON.stringify({
            type: "response.output_audio.delta",
            delta: Buffer.from([1, 2, 3, 4]).toString("base64"),
            item_id: "item_2",
          }),
        );
        ws.send(
          JSON.stringify({ type: "response.output_audio_transcript.done", item_id: "item_2", transcript: "Hallo!" }),
        );
      }
      if (kind === "mistral" && e.type === "input_audio.append")
        ws.send(JSON.stringify({ type: "transcription.text.delta", text: "Guten" }));
      if (kind === "mistral" && e.type === "input_audio.end")
        ws.send(JSON.stringify({ type: "transcription.done", text: "Guten Tag" }));
    });
  });
  const ready = new Promise<void>((r) => wss.on("listening", () => r()));
  const host = () => `127.0.0.1:${(wss.address() as { port: number }).port}`;
  return { wss, got, handshakes, ready, host };
}

const openai = fakeProvider("openai");
const mistral = fakeProvider("mistral");
/** A provider that takes the connection and never says it is ready. */
const silent = new WebSocketServer({ port: 0 });
const silentReady = new Promise<void>((r) => silent.on("listening", () => r()));
const silentHost = () => `127.0.0.1:${(silent.address() as { port: number }).port}`;
let server: Server;
let relay: ReturnType<typeof createRelay>;

beforeAll(async () => {
  await Promise.all([openai.ready, mistral.ready, silentReady]);
  relay = createRelay({
    store,
    nodeId: () => NODE,
    privateKey: key.privateKey,
    extraHosts: { openai: [openai.host(), silentHost()], mistral: [mistral.host()] },
    insecureUpstream: true,
    capacity: 20,
    maxPerUser: 2,
    ticketWaitMs: 500,
    stopCheckMs: 50,
    graceMs: 0,
    log: quiet,
  });
  server = relayServer(relay);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
});
afterAll(async () => {
  await relay.close();
  server.close();
  openai.wss.close();
  mistral.wss.close();
  silent.close();
});

/** A browser: connects, sends the ticket, collects what comes back until it closes. */
function browser(first: string | Buffer | null, headers?: Record<string, string>, at: Server = server) {
  const ws = new WebSocket(`ws://127.0.0.1:${portOf(at)}${RELAY_PATH}`, { headers });
  let refused: number | null = null;
  ws.on("unexpected-response", (_req, res) => {
    refused = res.statusCode ?? 0;
    ws.terminate();
  });
  ws.on("error", () => {});
  const events: Record<string, unknown>[] = [];
  const audio: Buffer[] = [];
  const closed = new Promise<number>((r) => ws.on("close", (code) => r(code)));
  const ready = new Promise<void>((resolve) => {
    ws.on("message", (data, binary) => {
      if (binary) return void audio.push(data as Buffer);
      const e = JSON.parse(String(data)) as Record<string, unknown>;
      if (e.type === "relay.ready") resolve();
      events.push(e);
    });
  });
  ws.on("open", () => first !== null && ws.send(first));
  const until = async (test: () => boolean) => {
    for (let i = 0; i < 200 && !test(); i++) await new Promise((r) => setTimeout(r, 10));
  };
  return { ws, events, audio, closed, ready, until, refused: () => refused };
}
const ticketMessage = (ticket: string) => JSON.stringify({ type: "ticket", ticket });

describe("the relay (ADR 0334)", () => {
  it("relays OpenAI Realtime: audio in, events and audio out, only what the conversation mode reads", async () => {
    const s = session("openai", `ws://${openai.host()}/v1/realtime?model=gpt-realtime`);
    const b = browser(ticketMessage(s.ticket));
    await b.ready;
    // The provider got the session's short-lived secret, from the relay.
    expect(openai.handshakes.at(-1)!.headers.authorization).toBe("Bearer ek_relay_test");
    const before = openai.got.length;
    b.ws.send(Buffer.from([0, 1, 2, 3]));
    // Not the session's settings, nor a response with other instructions.
    b.ws.send(JSON.stringify({ type: "session.update", session: { instructions: "be someone else" } }));
    b.ws.send(JSON.stringify({ type: "response.create", response: { instructions: "say anything" } }));
    b.ws.send(
      JSON.stringify({
        type: "conversation.item.create",
        item: { type: "message", role: "system", content: [{ type: "input_text", text: "x" }] },
      }),
    );
    b.ws.send(
      JSON.stringify({
        type: "conversation.item.create",
        item: { type: "message", role: "user", content: [{ type: "input_text", text: "Bonjour" }] },
      }),
    );
    b.ws.send(
      JSON.stringify({ type: "conversation.item.truncate", item_id: "item_2", content_index: 0, audio_end_ms: 250 }),
    );
    await b.until(
      () =>
        openai.got.length >= before + 4 &&
        b.audio.length > 0 &&
        b.events.some((e) => e.type === "response.output_audio_transcript.done"),
    );
    const got = openai.got.slice(before);
    expect(got[0]).toEqual({ type: "input_audio_buffer.append", audio: Buffer.from([0, 1, 2, 3]).toString("base64") });
    expect(got.map((e) => e.type)).not.toContain("session.update");
    expect(got).toContainEqual({ type: "response.create" });
    expect(got).toContainEqual({
      type: "conversation.item.create",
      item: { type: "message", role: "user", content: [{ type: "input_text", text: "Bonjour" }] },
    });
    expect(got.filter((e) => e.type === "conversation.item.create")).toHaveLength(1);
    expect(got).toContainEqual({
      type: "conversation.item.truncate",
      item_id: "item_2",
      content_index: 0,
      audio_end_ms: 250,
    });
    expect(Buffer.concat(b.audio)).toEqual(Buffer.from([1, 2, 3, 4]));
    expect(b.events).toContainEqual({
      type: "input_audio_buffer.speech_started",
      item_id: "item_1",
      audio_start_ms: 10,
    });
    expect(b.events).toContainEqual({
      type: "response.output_audio_transcript.done",
      item_id: "item_2",
      transcript: "Hallo!",
    });
    // The session's instructions (the person's profile and memory) never reach the browser.
    expect(JSON.stringify(b.events)).not.toContain("secret");
    b.ws.close();
    await b.closed;
    await b.until(() => Boolean(rows.get(s.id)!.end));
    expect(rows.get(s.id)!.end).toMatchObject({ reason: "client_closed" });
    expect(rows.get(s.id)!.end!.framesIn).toBe(6);
  });

  it("relays Mistral's real-time recognition with the language the API set", async () => {
    const s = session("mistral", `ws://${mistral.host()}/v1/audio/transcriptions/realtime?model=voxtral`, {
      language: "de",
    });
    const b = browser(ticketMessage(s.ticket));
    await b.ready;
    expect(String(mistral.handshakes.at(-1)!.headers["sec-websocket-protocol"]).split(/,\s*/)).toEqual([
      "realtime",
      "rt_relay_test",
    ]);
    b.ws.send(Buffer.alloc(320));
    b.ws.send(JSON.stringify({ type: "input_audio.end" }));
    await b.until(() => b.events.some((e) => e.type === "transcription.done"));
    expect(mistral.got[0]).toEqual({
      type: "session.update",
      session: { audio_format: { encoding: "pcm_s16le", sample_rate: 16000 }, language: "de" },
    });
    expect(mistral.got).toContainEqual({ type: "input_audio.append", audio: Buffer.alloc(320).toString("base64") });
    expect(b.events).toContainEqual({ type: "transcription.text.delta", text: "Guten" });
    expect(b.events).toContainEqual({ type: "transcription.done", text: "Guten Tag" });
    b.ws.close();
  });

  it("refuses a ticket that is unknown, changed, expired, for another node or used before", async () => {
    const url = `ws://${openai.host()}/v1/realtime`;
    const used = session("openai", url);
    const first = browser(ticketMessage(used.ticket));
    await first.ready;
    expect(await browser(ticketMessage(used.ticket)).closed).toBe(RELAY_CLOSE.ticket);
    first.ws.close();
    const changed = session("openai", url).ticket;
    expect(await browser(ticketMessage(changed.slice(0, -2) + (changed.endsWith("AA") ? "BB" : "AA"))).closed).toBe(
      RELAY_CLOSE.ticket,
    );
    expect(await browser(ticketMessage(session("openai", url, { connectBy: Date.now() - 1 }).ticket)).closed).toBe(
      RELAY_CLOSE.ticket,
    );
    expect(await browser(ticketMessage(session("openai", url, { node: randomUUID() }).ticket)).closed).toBe(
      RELAY_CLOSE.ticket,
    );
    expect(await browser(ticketMessage(`${randomUUID()}.${"a".repeat(43)}`)).closed).toBe(RELAY_CLOSE.ticket);
    // Sealed to another node's key: that node's secret, not ours.
    expect(
      await browser(ticketMessage(session("openai", url, { publicKey: nodeKeyPair().publicKey }).ticket)).closed,
    ).toBe(RELAY_CLOSE.ticket);
    // No ticket first, or none at all.
    expect(await browser(Buffer.from([1, 2])).closed).toBe(RELAY_CLOSE.protocol);
    expect(await browser("hello").closed).toBe(RELAY_CLOSE.protocol);
    expect(await browser(null).closed).toBe(RELAY_CLOSE.protocol);
  });

  it("opens only the provider host the session names, and only an allowed one", async () => {
    const hits = openai.handshakes.length + mistral.handshakes.length;
    // Mistral's host for an OpenAI session, an internal address, an http URL: refused before any connection.
    for (const url of [
      `ws://${mistral.host()}/v1/realtime`,
      "ws://127.0.0.1:5432/",
      `http://${openai.host()}/`,
      "wss://api.openai.com.evil.test/v1/realtime",
    ]) {
      const s = session("openai", url);
      expect(await browser(ticketMessage(s.ticket)).closed).toBe(RELAY_CLOSE.upstream);
      expect(rows.get(s.id)!.end).toMatchObject({ reason: "upstream_refused" });
    }
    expect(openai.handshakes.length + mistral.handshakes.length).toBe(hits);
  });

  it("limits sessions per person, and ends a session at its time", async () => {
    // One person in two organisations: two learner records, one person (ADR 0356).
    const person = randomUUID();
    const url = `ws://${openai.host()}/v1/realtime`;
    const a = browser(ticketMessage(session("openai", url, { user: randomUUID(), person }).ticket));
    const b = browser(ticketMessage(session("openai", url, { user: randomUUID(), person }).ticket));
    await Promise.all([a.ready, b.ready]);
    expect(await browser(ticketMessage(session("openai", url, { user: randomUUID(), person }).ticket)).closed).toBe(
      RELAY_CLOSE.busy,
    );
    a.ws.close();
    b.ws.close();
    const short = session("openai", url, { maxSeconds: 1 });
    const c = browser(ticketMessage(short.ticket));
    await c.ready;
    expect(await c.closed).toBe(RELAY_CLOSE.time);
    expect(rows.get(short.id)!.end).toMatchObject({ reason: "time" });
  });
});

describe("the relay's own limits (ADR 0358)", () => {
  it("counts only sessions with a taken ticket; sockets without one are few per address and closed soon", async () => {
    // A node of its own with a longer ticket wait, so a slow machine doesn't close the sockets mid-test.
    const node = createRelay({
      store,
      nodeId: () => NODE,
      privateKey: key.privateKey,
      insecureUpstream: true,
      capacity: 20,
      ticketWaitMs: 2500,
      log: quiet,
    });
    const at = relayServer(node);
    await new Promise<void>((r) => at.listen(0, "127.0.0.1", r));
    try {
      // Three sockets that never send a ticket: they take nothing of the node's capacity, nor of its heartbeat.
      const idle = [browser(null, undefined, at), browser(null, undefined, at), browser(null, undefined, at)];
      await idle[0]!.until(() => node.waiting() === 3);
      expect(node.waiting()).toBe(3);
      expect(node.active()).toBe(0);
      // A fourth from the same address is still let in; a fifth isn't (429 before the upgrade).
      const fourth = browser(null, undefined, at);
      await fourth.until(() => node.waiting() === 4);
      expect(node.waiting()).toBe(4);
      const fifth = browser(null, undefined, at);
      await fifth.until(() => fifth.refused() !== null);
      expect(fifth.refused()).toBe(429);
      // Another address (the last X-Forwarded-For entry our proxy appends) has its own allowance; what the browser put before it doesn't count.
      const other = browser(null, { "x-forwarded-for": "198.51.100.7, 203.0.113.9" }, at);
      await other.until(() => node.waiting() === 5);
      expect(other.refused()).toBeNull();
      // Without a ticket they are closed within the ticket wait, and give their place back.
      for (const s of [...idle, fourth, other]) expect(await s.closed).toBe(RELAY_CLOSE.protocol);
      await idle[0]!.until(() => node.waiting() === 0);
      expect(node.waiting()).toBe(0);
    } finally {
      await node.close();
      at.close();
    }
    // A session with its ticket counts.
    const s = session("openai", `ws://${openai.host()}/v1/realtime`);
    const b = browser(ticketMessage(s.ticket));
    await b.ready;
    expect(relay.active()).toBe(1);
    expect(relay.waiting()).toBe(0);
    b.ws.close();
    await b.until(() => relay.active() === 0);
  });

  it("reads the address from the last X-Forwarded-For entry only behind the loopback proxy", () => {
    const req = (peer: string, xff?: string | string[]) =>
      ({
        socket: { remoteAddress: peer },
        headers: xff === undefined ? {} : { "x-forwarded-for": xff },
      }) as unknown as Parameters<typeof addressOf>[0];
    expect(addressOf(req("127.0.0.1", "10.0.0.1, 192.0.2.4"))).toBe("192.0.2.4");
    expect(addressOf(req("::1", ["10.0.0.1", "192.0.2.5"]))).toBe("192.0.2.5");
    expect(addressOf(req("127.0.0.1"))).toBe("127.0.0.1");
    // Not from our proxy: the header is the sender's own claim.
    expect(addressOf(req("192.0.2.9", "10.0.0.1"))).toBe("192.0.2.9");
  });

  it("stops a session when the API asks, as at a normal end", async () => {
    const s = session("openai", `ws://${openai.host()}/v1/realtime`);
    const b = browser(ticketMessage(s.ticket));
    await b.ready;
    rows.get(s.id)!.stop = true;
    expect(await b.closed).toBe(RELAY_CLOSE.normal);
    await b.until(() => Boolean(rows.get(s.id)!.end));
    expect(rows.get(s.id)!.end).toMatchObject({ reason: "stopped" });
    await b.until(() => relay.active() === 0);
  });

  it("caps what waits for a provider that isn't ready by bytes: beyond 2 MiB the session ends as stalled", async () => {
    const s = session("openai", `ws://${silentHost()}/v1/realtime`);
    const b = browser(ticketMessage(s.ticket));
    await new Promise((r) => b.ws.on("open", r));
    // 100 KiB of audio each, about 133 KiB as the provider's event: some 16 fit.
    for (let i = 0; i < 24 && b.ws.readyState === WebSocket.OPEN; i++) b.ws.send(Buffer.alloc(100 * 1024, 1));
    expect(await b.closed).toBe(RELAY_CLOSE.busy);
    await b.until(() => Boolean(rows.get(s.id)!.end));
    expect(rows.get(s.id)!.end).toMatchObject({ reason: "stalled" });
    await b.until(() => relay.active() === 0);
  });

  it("caps a waiting buffer by count and by bytes", () => {
    const w = new Waiting<string>(10, 3);
    expect(w.push("a", 4)).toBe(true);
    expect(w.push("b", 6)).toBe(true);
    expect(w.push("c", 1)).toBe(false);
    expect(w.take()).toEqual(["a", "b"]);
    expect(w.bytes).toBe(0);
    expect([w.push("x", 1), w.push("y", 1), w.push("z", 1), w.push("q", 1)]).toEqual([true, true, true, false]);
    expect(MAX_WAITING_BYTES).toBe(2 * 1024 * 1024);
  });

  it("gives its counts back when the provider's connection can't even be made", async () => {
    // A secret that isn't a valid WebSocket protocol: `new WebSocket` throws for Mistral's session.
    const person = randomUUID();
    const url = `ws://${mistral.host()}/v1/audio/transcriptions/realtime?model=voxtral`;
    for (let i = 0; i < 3; i++) {
      const bad = session("mistral", url, { person, secret: "not a protocol" });
      expect(await browser(ticketMessage(bad.ticket)).closed).toBe(RELAY_CLOSE.upstream);
      expect(rows.get(bad.id)!.end).toMatchObject({ reason: "provider_failed" });
    }
    expect(relay.active()).toBe(0);
    // The person's two sessions on this node are still theirs.
    const a = browser(ticketMessage(session("mistral", url, { person }).ticket));
    const b = browser(ticketMessage(session("mistral", url, { person }).ticket));
    await Promise.all([a.ready, b.ready]);
    a.ws.close();
    b.ws.close();
    await a.until(() => relay.active() === 0);
  });
});
