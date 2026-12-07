import { createPublicAiTestApp } from "./public-fixtures.js";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, LiveApprovalsView } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { AiKeys, inScope, insertConnection, saveRoutes, saveScopeSettings, setModel } from "../src/ai/connections.js";
import { addUser, approveLive, bearer, LIVE_APPROVAL, relayNode, signup, type TestContext } from "./helpers.js";

/**
 * Approval of the live providers (ADR 0311): the register of an organisation's
 * entries (its admins only, within the organisation, logged), and the gate before a live session is
 * handed to the browser, with the owner being whose provider is used (the platform's AI for the
 * platform's own learners and platform sessions, else the organisation's).
 */
const minted: string[] = [];

/** An OpenAI-compatible fake: models, Mistral client sessions, OpenAI realtime client secrets. */
function fake(): Server {
  return createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const path = req.url ?? "";
      const json = (v: unknown, status = 200) => (
        res.writeHead(status, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      if (path.endsWith("/models"))
        return json({ data: [{ id: "voxtral-mini-transcribe-2" }, { id: "gpt-realtime-mini" }] });
      if (path.endsWith("/client/sessions")) {
        minted.push("mistral");
        return json(
          { client_secret: { value: "rt_test", expires_at: new Date(Date.now() + 900_000).toISOString() } },
          201,
        );
      }
      if (path.endsWith("/realtime/client_secrets")) {
        minted.push("openai");
        return json({ value: "ek_test", expires_at: Math.floor(Date.now() / 1000) + 600 });
      }
      if (path.endsWith("/audio/transcriptions"))
        return json({ duration: 1, segments: [{ start: 0, end: 1, text: "Hallo" }] });
      json({
        model: "fake",
        choices: [{ message: { content: "pong" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });
    });
  });
}

let server: Server;
let ctx: TestContext;
const url = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

beforeAll(async () => {
  server = fake();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  ctx = await createPublicAiTestApp({ ai: { ...loadConfig().ai, fallback: null } });
}, 60_000);
afterAll(async () => {
  // The test database is shared: the next files expect no platform AI settings or entries.
  await ctx.services.sql`delete from platform.live_provider_approvals`;
  await ctx.services.sql`delete from platform.ai_connections`;
  await ctx.services.sql`delete from platform.ai_scope_settings`;
  await ctx.close();
  server.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST" | "DELETE", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const pairs = async (u: AuthResponse) =>
  ((await call(u, "GET", "/v1/admin/live-providers")).json() as LiveApprovalsView).pairs;
const tenantOf = async (u: AuthResponse) =>
  (await ctx.services.sql<{ tenantId: string }[]>`select tenant_id from users where id = ${u.user.id}`)[0]!.tenantId;

/** The platform's entry, as the admin console records it. */
const approvePlatform = (provider: string, mode: string) => ctx.services.sql`
  insert into platform.live_provider_approvals (tenant_id, provider, mode, legal_basis, dpa_reference, transfer_basis, transfer_details, data_flows)
  values (null, ${provider}, ${mode}, ${LIVE_APPROVAL.legalBasis}, ${LIVE_APPROVAL.dpaReference}, 'eu_only', 'Mistral AI SAS, Paris; processed in the EU', ${LIVE_APPROVAL.dataFlows})
`;

describe("the register of an organisation's live providers", () => {
  it("is recorded, changed and removed by the organisation's admins, logged, and stays within the organisation", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const student = await addUser(ctx.app, owner, "student");
    const other = await signup(ctx.app);

    // Nothing is filled in: every live mode on the organisation's own provider is closed.
    const start = await pairs(owner);
    expect(start.map((p) => `${p.provider}:${p.mode}`)).toEqual([
      "openai:live_conversation",
      "mistral:live_transcription",
      "liveavatar:live_tutor",
      "liveavatar:presenter",
    ]);
    expect(start.every((p) => p.approval === null)).toBe(true);

    // Members neither read nor record.
    for (const u of [trainer, student]) {
      expect((await call(u, "GET", "/v1/admin/live-providers")).statusCode).toBe(403);
      expect(
        (await call(u, "PUT", "/v1/admin/live-providers/openai/live_conversation", LIVE_APPROVAL)).statusCode,
      ).toBe(403);
    }
    // A provider only for the modes it serves; every field is needed.
    expect((await call(owner, "PUT", "/v1/admin/live-providers/openai/live_tutor", LIVE_APPROVAL)).statusCode).toBe(
      400,
    );
    expect(
      (
        await call(owner, "PUT", "/v1/admin/live-providers/openai/live_conversation", {
          ...LIVE_APPROVAL,
          transferDetails: "",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call(owner, "PUT", "/v1/admin/live-providers/openai/live_conversation", {
          ...LIVE_APPROVAL,
          transferBasis: "consent",
        })
      ).statusCode,
    ).toBe(400);

    const saved = await call(owner, "PUT", "/v1/admin/live-providers/openai/live_conversation", {
      ...LIVE_APPROVAL,
      reviewOn: "2027-11-01",
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const entry = (saved.json() as LiveApprovalsView).pairs.find((p) => p.mode === "live_conversation")!.approval!;
    expect(entry).toMatchObject({
      ...LIVE_APPROVAL,
      reviewOn: "2027-11-01",
      recordedBy: owner.user.name,
      updatedBy: owner.user.name,
    });

    const changed = await call(owner, "PUT", "/v1/admin/live-providers/openai/live_conversation", {
      ...LIVE_APPROVAL,
      transferBasis: "scc",
      transferDetails: "OpenAI Ireland Ltd; SCC module 2 in the DPA",
    });
    expect(
      (changed.json() as LiveApprovalsView).pairs.find((p) => p.mode === "live_conversation")!.approval,
    ).toMatchObject({ transferBasis: "scc", reviewOn: null, recordedAt: entry.recordedAt });

    // Another organisation sees nothing of it and can't remove it.
    expect((await pairs(other)).every((p) => p.approval === null)).toBe(true);
    expect((await call(other, "DELETE", "/v1/admin/live-providers/openai/live_conversation")).statusCode).toBe(404);
    expect((await pairs(owner)).find((p) => p.mode === "live_conversation")!.approval).not.toBeNull();
    expect((await call(student, "DELETE", "/v1/admin/live-providers/openai/live_conversation")).statusCode).toBe(403);

    const removed = await call(owner, "DELETE", "/v1/admin/live-providers/openai/live_conversation");
    expect(removed.statusCode).toBe(200);
    expect((removed.json() as LiveApprovalsView).pairs.every((p) => p.approval === null)).toBe(true);
    expect((await call(owner, "DELETE", "/v1/admin/live-providers/openai/live_conversation")).statusCode).toBe(404);

    // The organisation's audit log keeps what was recorded, changed and removed.
    const log = await ctx.services.sql<{ action: string; target: string; details: Record<string, unknown> }[]>`
      select action, target, details from audit_log where tenant_id = ${await tenantOf(owner)} and action like 'live_provider.%' order by seq`;
    expect(log.map((l) => l.action)).toEqual([
      "live_provider.recorded",
      "live_provider.changed",
      "live_provider.removed",
    ]);
    expect(log[0]).toMatchObject({
      target: "live_provider:openai:live_conversation",
      details: { transferBasis: "adequacy", reviewOn: "2027-11-01" },
    });
    expect(log[1]!.details).toMatchObject({
      transferBasis: "scc",
      transferDetails: "OpenAI Ireland Ltd; SCC module 2 in the DPA",
    });
  });
});

/** A provider on the fake server with a model per role, in the organisation's set-up; returns its id. */
async function orgProvider(
  u: AuthResponse,
  vendor: "mistral" | "openai" | "compatible",
  models: Record<string, string>,
) {
  const made = await call(u, "POST", "/v1/admin/ai/connections", {
    vendor,
    ...(vendor === "compatible" ? {} : { apiKey: `${vendor}-key-123` }),
    endpoint: url(),
    models,
  });
  expect(made.statusCode, made.body).toBe(201);
  return made.json().id as string;
}

describe("the gate before a live session", () => {
  it("asks the organisation's entry for its own providers, and the platform's for the platform's AI", async () => {
    // The platform's AI: real-time recognition at Mistral.
    const platform = await inScope(ctx.services.sql, null, async (tx) => {
      const id = await insertConnection(
        tx,
        null,
        new AiKeys({ kms: ctx.services.kms }),
        { name: "Mistral (platform)", vendor: "mistral", apiKey: null, keyHint: null, endpoint: url() },
        null,
      );
      await setModel(tx, null, id, { role: "transcription", model: "voxtral-mini-transcribe-2" });
      await saveRoutes(tx, null, { "transcription.realtime": [id] }, true);
      await saveScopeSettings(tx, null, { enabled: true }, null);
      return id;
    });
    expect(platform).toBeTruthy();

    // An organisation with its own Mistral and OpenAI for the live modes.
    const owner = await signup(ctx.app);
    await orgProvider(owner, "compatible", { standard: "fake-chat" });
    const m = await orgProvider(owner, "mistral", { transcription: "voxtral-mini-transcribe-2" });
    const o = await orgProvider(owner, "openai", { voice: "gpt-realtime-mini" });
    const routes = (await call(owner, "GET", "/v1/admin/ai")).json().ai.routes;
    expect(
      (
        await call(owner, "PUT", "/v1/admin/ai/routing", {
          routes: { ...routes, "transcription.realtime": [m], "voice.agent": [o] },
        })
      ).statusCode,
    ).toBe(200);
    const made = await call(owner, "POST", "/v1/mentor/conversations", {});
    expect(made.statusCode, made.body).toBe(201);
    const conversation = made.json().conversation as { id: string };
    // One of the platform's own learners in the organisation: the platform's AI.
    const free = await addUser(ctx.app, owner, "student");
    await ctx.services.sql`update users set external = true where id = ${free.user.id}`;

    // Without any entry: closed for both, nothing minted.
    const before = minted.length;
    expect((await call(owner, "POST", "/v1/me/voice/realtime-recognition")).json()).toMatchObject({
      error: "live_provider_not_approved",
      owner: "organisation",
      recordIn: "portal",
    });
    expect((await call(free, "POST", "/v1/me/voice/realtime-recognition")).json()).toMatchObject({
      error: "live_provider_not_approved",
      owner: "platform",
      recordIn: null,
    });
    expect((await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/voice-agent`)).json()).toMatchObject(
      { error: "live_provider_not_approved", mode: "live_conversation" },
    );
    expect(minted.length).toBe(before);

    // The organisation's entry opens its own provider, not the platform's (through our relay, ADR 0334).
    await relayNode(ctx.services.sql);
    await approveLive(ctx.app, owner, "mistral", "live_transcription");
    expect((await call(owner, "POST", "/v1/me/voice/realtime-recognition")).statusCode).toBe(200);
    expect((await call(owner, "GET", "/v1/me/dictation")).json()).toMatchObject({
      realtime: true,
      agent: false,
      agentBlocked: { mode: "live_conversation", owner: "organisation" },
    });
    expect((await call(free, "POST", "/v1/me/voice/realtime-recognition")).json().error).toBe(
      "live_provider_not_approved",
    );
    expect((await call(free, "GET", "/v1/me/dictation")).json()).toMatchObject({ whose: "platform", realtime: false });
    // Nobody in the portal records the platform's entry: that is the console's (ADR 0450).
    expect((await call(free, "POST", "/v1/me/voice/realtime-recognition")).json()).toMatchObject({
      error: "live_provider_not_approved",
      owner: "platform",
      recordIn: null,
    });

    // The platform's entry (recorded in the console) opens the platform's AI, and doesn't stand in for an organisation's.
    await approvePlatform("mistral", "live_transcription");
    const rt = await call(free, "POST", "/v1/me/voice/realtime-recognition");
    expect(rt.statusCode, rt.body).toBe(200);
    // A ticket for our relay; the provider's session secret stays on the server side.
    expect(rt.json()).toMatchObject({ url: "wss://relay.academy.test/v1/session", sampleRate: 16000 });
    expect(rt.body).not.toContain("rt_test");
    expect((await call(free, "GET", "/v1/me/dictation")).json()).toMatchObject({ whose: "platform", realtime: true });
    expect((await call(owner, "DELETE", "/v1/admin/live-providers/mistral/live_transcription")).statusCode).toBe(200);
    expect((await call(owner, "POST", "/v1/me/voice/realtime-recognition")).json().error).toBe(
      "live_provider_not_approved",
    );
    expect((await call(owner, "GET", "/v1/me/dictation")).json().realtime).toBe(false);

    // The live conversation has its own entry.
    await approveLive(ctx.app, owner, "openai", "live_conversation");
    const agent = await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/voice-agent`);
    expect(agent.statusCode, agent.body).toBe(200);
    expect(minted.at(-1)).toBe("openai");
    expect((await call(owner, "GET", "/v1/me/dictation")).json()).toMatchObject({ agent: true, agentBlocked: null });
  });

  it("leaves request/response AI alone", async () => {
    const owner = await signup(ctx.app);
    await orgProvider(owner, "mistral", { transcription: "voxtral-mini-transcribe-2" });
    const wav = Buffer.concat([Buffer.from("RIFF....WAVEfmt "), Buffer.alloc(4000, 1)]);
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/me/dictation",
      headers: { ...bearer(owner.token), "content-type": "audio/wav" },
      payload: wav,
    });
    expect(res.statusCode, res.body).toBe(200);
  });
});
