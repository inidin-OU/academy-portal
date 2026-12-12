import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { nodeKeyPair, pgRelayStore, publicKeyOf, readTicket, registeredKey, unseal } from "@academy/relay-protocol";
import { loadConfig } from "../src/config.js";
import {
  chargeRelaySessions,
  MAX_OPEN_PER_USER,
  openRelaySession,
  pickNode,
  stopRelayed,
  sweepRelaySessions,
} from "../src/relay/sessions.js";
import { approveLive, bearer, createTestApp, relayNode, signup, TEST_RELAY_KEY, type TestContext } from "./helpers.js";

/** A fake OpenAI and Mistral: client secrets and client sessions, as the relay's provider. */
function fake(): Server {
  return createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const json = (v: unknown, status = 200) => (
        res.writeHead(status, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      const path = req.url ?? "";
      if (path.endsWith("/models"))
        return json({
          data: [{ id: "gpt-realtime-mini" }, { id: "voxtral-mini-transcribe-2" }, { id: "fake-whisper" }],
        });
      if (path.endsWith("/realtime/client_secrets"))
        return json({ value: "ek_relay_secret", expires_at: Math.floor(Date.now() / 1000) + 600 });
      if (path.endsWith("/client/sessions"))
        return json(
          { client_secret: { value: "rt_relay_secret", expires_at: new Date(Date.now() + 900_000).toISOString() } },
          201,
        );
      json({ choices: [{ message: { content: "pong" } }] });
    });
  });
}

let server: Server;
let ctx: TestContext;
let node: string;
const url = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const call = (u: AuthResponse, method: "GET" | "PUT" | "POST", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });

beforeAll(async () => {
  server = fake();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({ ai: { ...loadConfig().ai, fallback: null } });
  node = await relayNode(ctx.services.sql);
}, 60_000);
afterAll(async () => {
  await ctx.close();
  server.close();
});

/** An organisation whose real-time recognition (Mistral) and live conversation (OpenAI) are set up. */
async function liveOrg(approved = true) {
  const owner = await signup(ctx.app);
  const made = async (body: object) => {
    const res = await call(owner, "POST", "/v1/admin/ai/connections", { endpoint: url(), ...body });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().id as string;
  };
  await made({ vendor: "compatible", models: { standard: "fake-chat", transcription: "fake-whisper" } });
  const m = await made({
    vendor: "mistral",
    apiKey: "mistral-key-123",
    models: { transcription: "voxtral-mini-transcribe-2" },
  });
  const o = await made({ vendor: "openai", apiKey: "openai-key-123", models: { voice: "gpt-realtime-mini" } });
  const routes = (await call(owner, "GET", "/v1/admin/ai")).json().ai.routes;
  expect(
    (
      await call(owner, "PUT", "/v1/admin/ai/routing", {
        routes: { ...routes, "transcription.realtime": [m], "voice.agent": [o] },
      })
    ).statusCode,
  ).toBe(200);
  if (approved) {
    await approveLive(ctx.app, owner, "mistral", "live_transcription");
    await approveLive(ctx.app, owner, "openai", "live_conversation");
  }
  const conversation = (await call(owner, "POST", "/v1/mentor/conversations", {})).json().conversation as {
    id: string;
  };
  return { owner, conversation };
}

const rowsOf = (userId: string) =>
  ctx.services.sql<
    {
      id: string;
      nodeId: string;
      provider: string;
      mode: string;
      upstreamHost: string;
      ticketHash: string | null;
      credential: string | null;
      maxSeconds: number;
    }[]
  >`
    select * from relay_sessions where user_id = ${userId} order by created_at`;

describe("live sessions through our relay (ADR 0334)", () => {
  it("hands the browser a relay node and a one-time ticket; the provider's secret goes sealed to the node only", async () => {
    await relayNode(ctx.services.sql);
    const { owner, conversation } = await liveOrg();
    const rt = await call(owner, "POST", "/v1/me/voice/realtime-recognition?language=de");
    expect(rt.statusCode, rt.body).toBe(200);
    const agent = await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/voice-agent`);
    expect(agent.statusCode, agent.body).toBe(200);
    for (const [res, secret] of [
      [rt, "rt_relay_secret"],
      [agent, "ek_relay_secret"],
    ] as const) {
      const view = res.json();
      expect(view.url).toBe("wss://relay.academy.test/v1/session");
      expect(readTicket(view.ticket)).not.toBeNull();
      // Neither the provider's secret, its key, nor its address reach the browser.
      for (const leak of [secret, "openai-key-123", "mistral-key-123", "127.0.0.1"])
        expect(res.body).not.toContain(leak);
      expect(Object.keys(view).sort()).toEqual(
        [
          "connectBy",
          "expiresAt",
          "language",
          "model",
          "sampleRate",
          "ticket",
          "url",
          ...(view.notice !== undefined ? ["notice"] : []),
        ].sort(),
      );
    }
    const rows = await rowsOf(owner.user.id);
    expect(rows.map((r) => [r.provider, r.mode, r.nodeId])).toEqual([
      ["mistral", "live_transcription", node],
      ["openai", "live_conversation", node],
    ]);
    // The row holds only the ticket's hash; the credential opens only with the node's key, for its own row.
    const [mistral, openai] = rows;
    expect(mistral!.ticketHash).toBe(readTicket(rt.json().ticket)!.hash);
    expect(mistral!.credential).not.toContain("rt_relay_secret");
    expect(JSON.parse(unseal(TEST_RELAY_KEY, mistral!.credential!, mistral!.id))).toEqual({
      url: expect.stringMatching(
        /^ws:\/\/127\.0\.0\.1:\d+\/v1\/audio\/transcriptions\/realtime\?model=voxtral-mini-transcribe-realtime-3$/,
      ),
      secret: "rt_relay_secret",
      language: "de",
    });
    expect(JSON.parse(unseal(TEST_RELAY_KEY, openai!.credential!, openai!.id))).toEqual({
      url: expect.stringMatching(/^ws:\/\/127\.0\.0\.1:\d+\/v1\/realtime\?model=gpt-realtime-mini$/),
      secret: "ek_relay_secret",
    });
    expect(() => unseal(TEST_RELAY_KEY, openai!.credential!, mistral!.id)).toThrow();
    expect(() => unseal(nodeKeyPair().privateKey, openai!.credential!, openai!.id)).toThrow();
    expect(openai!.upstreamHost).toMatch(/^127\.0\.0\.1:\d+$/);
  });

  it("lets the node take a session once, only with the right ticket, on the right node, in time", async () => {
    await relayNode(ctx.services.sql);
    const { owner } = await liveOrg();
    const store = pgRelayStore(ctx.services.sql);
    const ticket = async () =>
      readTicket((await call(owner, "POST", "/v1/me/voice/realtime-recognition")).json().ticket)!;
    const a = await ticket();
    // Another node, a changed ticket: nothing.
    expect(await store.claim(randomUUID(), a.sessionId, a.hash)).toBeNull();
    expect(
      await store.claim(
        node,
        a.sessionId,
        a.hash.replace(/^./, (c) => (c === "0" ? "1" : "0")),
      ),
    ).toBeNull();
    const taken = await store.claim(node, a.sessionId, a.hash);
    expect(taken).toMatchObject({
      id: a.sessionId,
      userId: owner.user.id,
      provider: "mistral",
      mode: "live_transcription",
    });
    // The node counts its own limit by the person: the platform account, so two memberships are one person (ADR 0356).
    const [own] = await ctx.services.sql<
      { accountId: string | null }[]
    >`select account_id from users where id = ${owner.user.id}`;
    expect(taken!.personId).toBe(own!.accountId ?? owner.user.id);
    expect(unseal(TEST_RELAY_KEY, taken!.sealed, a.sessionId)).toContain("rt_relay_secret");
    // Used: the ticket and the secret are gone from the row, a second try gets nothing.
    expect(await store.claim(node, a.sessionId, a.hash)).toBeNull();
    const [row] = await ctx.services.sql<
      { ticketHash: string | null; credential: string | null; connectedAt: Date | null }[]
    >`select ticket_hash, credential, connected_at from relay_sessions where id = ${a.sessionId}`;
    expect(row).toMatchObject({ ticketHash: null, credential: null });
    expect(row!.connectedAt).not.toBeNull();
    // Counts and durations only at the end.
    await store.end(node, a.sessionId, { seconds: 12.4, framesIn: 40, framesOut: 7, reason: "client_closed" });
    const [ended] = await ctx.services.sql<
      { seconds: number; framesIn: string; endReason: string }[]
    >`select seconds, frames_in, end_reason from relay_sessions where id = ${a.sessionId}`;
    expect(ended).toMatchObject({ seconds: 12, framesIn: "40", endReason: "client_closed" });
    // Expired: not taken; the sweep clears its secret.
    const b = await ticket();
    await ctx.services
      .sql`update relay_sessions set connect_by = now() - interval '1 second' where id = ${b.sessionId}`;
    expect(await store.claim(node, b.sessionId, b.hash)).toBeNull();
    await sweepRelaySessions(ctx.services.sql);
    const [swept] = await ctx.services.sql<
      { credential: string | null; endReason: string }[]
    >`select credential, end_reason from relay_sessions where id = ${b.sessionId}`;
    expect(swept).toEqual({ credential: null, endReason: "not_connected" });
  });

  it("keeps the gates before any ticket: not approved, not offered AI; and limits open sessions per person", async () => {
    await relayNode(ctx.services.sql);
    const { owner, conversation } = await liveOrg(false);
    expect((await call(owner, "POST", "/v1/me/voice/realtime-recognition")).json()).toMatchObject({
      error: "live_provider_not_approved",
      provider: "mistral",
    });
    expect((await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/voice-agent`)).json()).toMatchObject(
      { error: "live_provider_not_approved", provider: "openai" },
    );
    expect(await rowsOf(owner.user.id)).toEqual([]);
    await approveLive(ctx.app, owner, "mistral", "live_transcription");
    for (let i = 0; i < 5; i++)
      expect((await call(owner, "POST", "/v1/me/voice/realtime-recognition")).statusCode).toBe(200);
    const busy = await call(owner, "POST", "/v1/me/voice/realtime-recognition");
    expect([busy.statusCode, busy.json().error]).toEqual([429, "relay_busy"]);
  });

  it("counts the open sessions per person, not per membership: a second organisation adds none", async () => {
    const sql = ctx.services.sql;
    const nodeId = await relayNode(sql);
    const a = await signup(ctx.app);
    const [m] = await sql<{ accountId: string }[]>`select account_id from users where id = ${a.user.id}`;
    for (let i = 0; i < MAX_OPEN_PER_USER; i++) {
      await sql`insert into relay_sessions (id, node_id, tenant_id, user_id, provider, mode, upstream_host, connect_by, max_seconds, connected_at)
        values (${randomUUID()}, ${nodeId}, ${a.user.tenantId}, ${a.user.id}, 'mistral', 'live_transcription', 'api.mistral.ai', now() + interval '1 minute', 600, now())`;
    }
    const credential = { url: "wss://api.mistral.ai/v1/audio/transcriptions/realtime", secret: "rt_x" };
    // The same person in another organisation (another membership, the same account).
    const other = {
      sub: randomUUID(),
      tid: randomUUID(),
      roles: ["student" as const],
      name: "A",
      email: a.user.email,
      acc: m!.accountId,
    };
    await expect(
      openRelaySession(sql, { user: other, provider: "mistral", credential, maxSeconds: 60, region: null }),
    ).rejects.toMatchObject({ statusCode: 429, code: "relay_busy" });
    // The platform's own session of that account counts with them too.
    const platform = {
      sub: m!.accountId,
      tid: "",
      roles: [],
      name: "A",
      email: a.user.email,
      acc: m!.accountId,
      kind: "account" as const,
    };
    await expect(
      openRelaySession(sql, { user: platform, provider: "mistral", credential, maxSeconds: 60, region: null }),
    ).rejects.toMatchObject({ statusCode: 429 });
    // Someone else is not held back by them.
    const b = await signup(ctx.app);
    const [n] = await sql<{ accountId: string }[]>`select account_id from users where id = ${b.user.id}`;
    const stranger = {
      sub: b.user.id,
      tid: b.user.tenantId,
      roles: ["student" as const],
      name: "B",
      email: b.user.email,
      acc: n!.accountId,
    };
    expect(
      (await openRelaySession(sql, { user: stranger, provider: "mistral", credential, maxSeconds: 60, region: null }))
        .ticket,
    ).toEqual(expect.any(String));
  });

  it("sends sessions only to an enabled node that beat recently, has room and a post-quantum key", async () => {
    await relayNode(ctx.services.sql);
    // What a node registers: the compact key (its ML-KEM key is looked up by hash, absent here).
    const pub = registeredKey(nodeKeyPair().publicKey).compact;
    // A node still on its X25519 key from before ADR 0610 (plain base64 SPKI).
    const old = publicKeyOf(Buffer.from(nodeKeyPair().privateKey.split(".")[1]!, "base64url").toString("base64"));
    const made = await ctx.services.sql<{ id: string }[]>`
      insert into relay_nodes (name, region, public_url, capacity, public_key, enabled, active_sessions, last_seen_at) values
        (${`stale-${randomUUID().slice(0, 8)}`}, 'eu-test', 'wss://stale.academy.test', 10000, ${pub}, true, 0, now() - interval '2 minutes'),
        (${`off-${randomUUID().slice(0, 8)}`}, 'eu-test', 'wss://off.academy.test', 10000, ${pub}, false, 0, now()),
        (${`full-${randomUUID().slice(0, 8)}`}, 'eu-test', 'wss://full.academy.test', 2, ${pub}, true, 2, now()),
        (${`v1-${randomUUID().slice(0, 8)}`}, 'eu-test', 'wss://v1.academy.test', 10000, ${old}, true, 0, now()),
        (${`nokem-${randomUUID().slice(0, 8)}`}, 'eu-test', 'wss://nokem.academy.test', 10000, ${pub}, true, 0, now())
      returning id`;
    try {
      for (let i = 0; i < 20; i++) {
        const picked = await pickNode(ctx.services.sql, "eu-test");
        expect(picked).not.toBeNull();
        expect(made.map((m) => m.id)).not.toContain(picked!.id);
      }
    } finally {
      await ctx.services.sql`delete from relay_nodes where id in ${ctx.services.sql(made.map((m) => m.id))}`;
    }
  });

  it("names the relay nodes among the servers the web app may connect to", async () => {
    await relayNode(ctx.services.sql);
    const context = await ctx.app.inject({ method: "GET", url: "/v1/portal/context?host=localhost" });
    expect(context.json().connectUrls).toContain("wss://relay.academy.test");
    expect(context.json().connectUrls).toContain(context.json().apiUrl);
    expect(JSON.stringify(context.json().connectUrls)).not.toMatch(/openai|mistral|liveavatar|heygen/);
  });
});

describe("the relay's review fixes (ADR 0358)", () => {
  const charge = () =>
    chargeRelaySessions({ sql: ctx.services.sql, redis: ctx.services.redis, router: ctx.services.aiRouter });
  const minutesUsed = async (u: AuthResponse) =>
    (await call(u, "GET", "/v1/me/dictation")).json().minutes.used as number;

  it("books a relayed session's minutes from the node's seconds, never from the browser's report", async () => {
    const sql = ctx.services.sql;
    const nodeId = await relayNode(sql);
    const store = pgRelayStore(sql);
    const { owner } = await liveOrg();
    // Ten minutes a day per person in this organisation.
    await sql`update tenants set voice_minutes_per_person = 10 where id = ${owner.user.tenantId}`;
    const first = await call(owner, "POST", "/v1/me/voice/realtime-recognition?language=de");
    expect(first.statusCode, first.body).toBe(200);
    const a = readTicket(first.json().ticket)!;
    const [row] = await sql<
      { maxSeconds: number; minutesOwner: string; charge: Record<string, unknown> }[]
    >`select max_seconds, minutes_owner, charge from relay_sessions where id = ${a.sessionId}`;
    expect(row).toMatchObject({
      maxSeconds: 600,
      minutesOwner: `u:${owner.user.id}`,
      charge: { kind: "realtime", platform: false, daily: 10 },
    });

    // While it is open its time is held: a second session doesn't get the same minutes again.
    const second = await call(owner, "POST", "/v1/me/voice/realtime-recognition?language=de");
    expect([second.statusCode, second.json().error]).toEqual([429, "voice_minutes"]);

    // A report from the browser counts nothing any more, however long it says.
    expect((await call(owner, "POST", "/v1/me/voice/usage", { kind: "realtime", seconds: 3600 })).statusCode).toBe(204);
    expect(await minutesUsed(owner)).toBe(0);

    // The node ran it two minutes; the sweep books exactly that, once, with its cost record.
    expect(await store.claim(nodeId, a.sessionId, a.hash)).not.toBeNull();
    await store.end(nodeId, a.sessionId, { seconds: 120, framesIn: 10, framesOut: 2, reason: "client_closed" });
    expect(await charge()).toBeGreaterThanOrEqual(1);
    expect(await minutesUsed(owner)).toBe(2);
    const [charged] = await sql<
      { chargedAt: Date | null }[]
    >`select charged_at from relay_sessions where id = ${a.sessionId}`;
    expect(charged!.chargedAt).not.toBeNull();
    const usage = await sql<
      { feature: string; audioSeconds: string }[]
    >`select feature, audio_seconds from ai_usage where user_id = ${owner.user.id} and purpose = 'transcription.realtime'`;
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ feature: "voice_realtime" });
    expect(Number(usage[0]!.audioSeconds)).toBe(120);
    await charge();
    expect(await minutesUsed(owner)).toBe(2);

    // What is left goes to the next one: eight minutes.
    const third = await call(owner, "POST", "/v1/me/voice/realtime-recognition?language=de");
    expect(third.statusCode, third.body).toBe(200);
    const t3 = readTicket(third.json().ticket)!;
    const [next] = await sql<
      { maxSeconds: number }[]
    >`select max_seconds from relay_sessions where id = ${t3.sessionId}`;
    expect(next!.maxSeconds).toBe(480);
    // One that ran past its time books its time only.
    expect(await store.claim(nodeId, t3.sessionId, t3.hash)).not.toBeNull();
    await store.end(nodeId, t3.sessionId, { seconds: 9000, framesIn: 1, framesOut: 1, reason: "time" });
    await charge();
    expect(await minutesUsed(owner)).toBe(10);
  });

  it("books the live conversation's minutes too", async () => {
    const sql = ctx.services.sql;
    const nodeId = await relayNode(sql);
    const { owner, conversation } = await liveOrg();
    const agent = await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/voice-agent`);
    expect(agent.statusCode, agent.body).toBe(200);
    const t = readTicket(agent.json().ticket)!;
    const store = pgRelayStore(sql);
    expect(await store.claim(nodeId, t.sessionId, t.hash)).not.toBeNull();
    await store.end(nodeId, t.sessionId, { seconds: 90, framesIn: 5, framesOut: 5, reason: "client_closed" });
    await charge();
    const [usage] = await sql<
      { feature: string; model: string; audioSeconds: string }[]
    >`select feature, model, audio_seconds from ai_usage where user_id = ${owner.user.id} and purpose = 'voice.agent'`;
    expect(usage).toMatchObject({ feature: "voice_agent", model: "gpt-realtime-mini" });
    expect(Number(usage!.audioSeconds)).toBe(90);
    expect(await minutesUsed(owner)).toBe(1.5);
  });

  it("opens one person's sessions one after another: at once, still no more than five", async () => {
    const sql = ctx.services.sql;
    await relayNode(sql);
    const a = await signup(ctx.app);
    const [m] = await sql<{ accountId: string }[]>`select account_id from users where id = ${a.user.id}`;
    const user = {
      sub: a.user.id,
      tid: a.user.tenantId,
      roles: ["student" as const],
      name: "A",
      email: a.user.email,
      acc: m!.accountId,
    };
    const credential = { url: "wss://api.mistral.ai/v1/audio/transcriptions/realtime", secret: "rt_x" };
    const tries = await Promise.allSettled(
      Array.from({ length: 9 }, () =>
        openRelaySession(sql, { user, provider: "mistral", credential, maxSeconds: 60, region: null }),
      ),
    );
    expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(MAX_OPEN_PER_USER);
    expect(tries.filter((t) => t.status === "rejected").map((t) => (t as PromiseRejectedResult).reason.code)).toEqual(
      Array(9 - MAX_OPEN_PER_USER).fill("relay_busy"),
    );
  });

  it("refuses a credential too long for the row with a clear answer, before anything is written", async () => {
    const sql = ctx.services.sql;
    await relayNode(sql);
    const a = await signup(ctx.app);
    const user = { sub: a.user.id, tid: a.user.tenantId, roles: ["student" as const], name: "A", email: a.user.email };
    const credential = {
      url: "wss://api.openai.com/v1/realtime",
      secret: "ek_x",
      avatar: {
        api: "https://api.liveavatar.com",
        sessionId: "s",
        sessionToken: "t",
        opening: "Hallo",
        scripts: { s1: "ä".repeat(160_000) },
      },
    };
    await expect(
      openRelaySession(sql, { user, provider: "liveavatar", credential, maxSeconds: 60, region: null }),
    ).rejects.toMatchObject({ statusCode: 422, code: "live_session_too_large" });
    expect(await rowsOf(a.user.id)).toEqual([]);
  });

  it("stops by the session it belongs to: one not connected at once, a running one through its node", async () => {
    const sql = ctx.services.sql;
    const nodeId = await relayNode(sql);
    const a = await signup(ctx.app);
    const user = { sub: a.user.id, tid: a.user.tenantId, roles: ["student" as const], name: "A", email: a.user.email };
    const credential = { url: "wss://api.mistral.ai/v1/audio/transcriptions/realtime", secret: "rt_x" };
    const ref = randomUUID();
    const waiting = await openRelaySession(sql, {
      user,
      provider: "mistral",
      credential,
      maxSeconds: 60,
      region: null,
      ref,
    });
    const running = await openRelaySession(sql, {
      user,
      provider: "mistral",
      credential,
      maxSeconds: 60,
      region: null,
      ref,
    });
    const other = await openRelaySession(sql, {
      user,
      provider: "mistral",
      credential,
      maxSeconds: 60,
      region: null,
      ref: randomUUID(),
    });
    const store = pgRelayStore(sql);
    const r = readTicket(running.ticket)!;
    expect(await store.claim(nodeId, r.sessionId, r.hash)).not.toBeNull();
    await stopRelayed(sql, [ref]);
    const rows = await sql<
      { id: string; endReason: string | null; stopRequestedAt: Date | null; credential: string | null }[]
    >`select id, end_reason, stop_requested_at, credential from relay_sessions where user_id = ${a.user.id}`;
    const by = new Map(rows.map((x) => [x.id, x]));
    expect(by.get(waiting.sessionId)).toMatchObject({ endReason: "stopped", credential: null, stopRequestedAt: null });
    expect(by.get(running.sessionId)!.stopRequestedAt).not.toBeNull();
    expect(by.get(other.sessionId)).toMatchObject({ endReason: null, stopRequestedAt: null });
    expect(await store.stops(nodeId, [running.sessionId, other.sessionId])).toEqual([running.sessionId]);
    expect(await store.stops(randomUUID(), [running.sessionId])).toEqual([]);
  });
});
