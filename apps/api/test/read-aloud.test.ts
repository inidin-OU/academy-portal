import { createPublicAiTestApp } from "./public-fixtures.js";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AiModelRole, AiPurpose, AuthResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { AiKeys, inScope, insertConnection, saveRoutes, saveScopeSettings, setModel } from "../src/ai/connections.js";
import { addUser, bearer, operatorSession, signup, uniqueSlug, type TestContext } from "./helpers.js";

/** What each speech server was asked to read: its name, the model, the voice and the text. */
const read: { server: string; model?: string; voice?: string; text?: string }[] = [];

/** An OpenAI-compatible server with a language model and speech output (and a list of voices). */
function speechServer(name: string): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = req.url ?? "";
      const json = (v: unknown) => (
        res.writeHead(200, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      if (path.endsWith("/models")) return json({ data: [{ id: `${name}-chat` }, { id: `${name}-tts` }] });
      if (path.includes("/audio/voices"))
        return json({
          items: [
            { id: "v-1", name: "Heidi", languages: ["de"] },
            { id: "v-2", name: "Paul" },
          ],
        });
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as {
        model?: string;
        voice?: string;
        input?: string;
      };
      if (path.endsWith("/audio/speech")) {
        read.push({ server: name, model: body.model, voice: body.voice, text: body.input });
        res.writeHead(200, { "content-type": "audio/mpeg" });
        return res.end(Buffer.from(`ID3 ${name} reads in ${body.voice}`));
      }
      json({
        choices: [{ message: { content: "pong" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });
    });
  });
}

let alpha: Server;
let beta: Server;
let ctx: TestContext;
let operator: AuthResponse;
const url = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

beforeAll(async () => {
  alpha = speechServer("alpha");
  beta = speechServer("beta");
  await Promise.all([alpha, beta].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
  const opsSlug = uniqueSlug("ops");
  ctx = await createPublicAiTestApp({ ai: { ...loadConfig().ai, fallback: null } });
  operator = await operatorSession(ctx, `owner@${opsSlug}.test`);
}, 60_000);
afterAll(async () => {
  // The test database is shared: the next files expect no platform AI settings.
  await ctx.services.sql`delete from platform.ai_connections`;
  await ctx.services.sql`delete from platform.ai_scope_settings`;
  await ctx.close();
  alpha.close();
  beta.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const readAloud = (u: AuthResponse, text: string) => call(u, "POST", "/v1/me/read-aloud", { text });

async function provider(u: AuthResponse, server: Server, models: Record<string, string>, extra: object = {}) {
  const made = await call(u, "POST", "/v1/admin/ai/connections", {
    vendor: "compatible",
    endpoint: url(server),
    models,
    ...extra,
  });
  expect(made.statusCode, made.body).toBe(201);
  return made.json().id as string;
}

/** A provider of the platform's AI on an own server, stored as the admin console stores it; returns its id. */
const platformProvider = (server: Server, models: Partial<Record<AiModelRole, string>>, voice?: string) =>
  inScope(ctx.services.sql, null, async (tx) => {
    const id = await insertConnection(
      tx,
      null,
      new AiKeys({ kms: ctx.services.kms }),
      { name: new URL(url(server)).host, vendor: "compatible", apiKey: null, keyHint: null, endpoint: url(server) },
      null,
    );
    for (const [role, model] of Object.entries(models))
      await setModel(tx, null, id, {
        role: role as AiModelRole,
        model: model!,
        voice: role === "speech" ? voice : undefined,
      });
    return id;
  });

/** The platform AI's tasks and its switch, as the admin console saves them. */
async function platformRouting(enabled: boolean, routes: Partial<Record<AiPurpose, string[]>>) {
  await inScope(ctx.services.sql, null, async (tx) => {
    await saveRoutes(tx, null, routes, true);
    await saveScopeSettings(tx, null, { enabled }, null);
  });
  ctx.services.aiRouter.forget(null);
}

describe("reading the AI's answers aloud (ADR 0197)", () => {
  it("reads with the companion's voice, else the narration's, and records the cost", async () => {
    const owner = await signup(ctx.app);
    await provider(owner, alpha, { standard: "alpha-chat" });
    expect((await call(owner, "GET", "/v1/me/read-aloud")).json()).toEqual({
      available: false,
      whose: "organisation",
      reason: "no_voice",
    });
    expect((await readAloud(owner, "Hallo")).json().error).toBe("speech_not_connected");

    // Only narration has a provider: the assistants' voice goes up the defaults to it.
    const a = await provider(
      owner,
      alpha,
      { standard: "alpha-chat", speech: "alpha-tts" },
      { voice: "v-1", prices: { speech: { input: 20, output: null } } },
    );
    expect((await call(owner, "GET", "/v1/me/read-aloud")).json()).toEqual({
      available: true,
      whose: "organisation",
      reason: null,
    });
    const spoken = await readAloud(owner, "Die Leinwand hat jetzt drei Blätter.");
    expect(spoken.statusCode, spoken.body).toBe(200);
    expect(spoken.headers["content-type"]).toContain("audio/mpeg");
    expect(spoken.rawPayload.toString()).toBe("ID3 alpha reads in v-1");
    expect(read.at(-1)).toMatchObject({
      server: "alpha",
      model: "alpha-tts",
      text: "Die Leinwand hat jetzt drei Blätter.",
    });
    const [usage] = await ctx.services.sql<
      { feature: string; purpose: string; connectionId: string; costEur: string }[]
    >`
      select feature, purpose, connection_id, cost_eur from ai_usage where user_id = ${owner.user.id} order by id desc limit 1
    `;
    expect(usage).toMatchObject({ feature: "read_aloud", purpose: "speech.assistant", connectionId: a });
    expect(Number(usage!.costEur)).toBeGreaterThan(0);

    // My own voice for the companion reads the assistants too.
    expect((await call(owner, "PUT", "/v1/me/voice", { voice: "v-2" })).statusCode).toBe(200);
    expect((await readAloud(owner, "Eins")).rawPayload.toString()).toBe("ID3 alpha reads in v-2");

    // The companion's own provider goes before the narration's; the assistants' own before both.
    const b = await provider(owner, beta, { standard: "beta-chat", speech: "beta-tts" }, { voice: "v-1" });
    const routes = (await call(owner, "GET", "/v1/admin/ai")).json().ai.routes;
    expect(
      (
        await call(owner, "PUT", "/v1/admin/ai/routing", {
          routes: { ...routes, "speech.narration": [a], "speech.companion": [b] },
        })
      ).statusCode,
    ).toBe(200);
    expect((await readAloud(owner, "Zwei")).rawPayload.toString()).toBe("ID3 beta reads in v-1");
    expect(
      (
        await call(owner, "PUT", "/v1/admin/ai/routing", {
          routes: { ...routes, "speech.narration": [a], "speech.companion": [b], "speech.assistant": [a] },
        })
      ).statusCode,
    ).toBe(200);
    expect(read.at(-1)!.server).toBe("beta");
    expect((await readAloud(owner, "Drei")).rawPayload.toString()).toBe("ID3 alpha reads in v-2");
  });

  it("refuses learners their organisation offers no AI, and texts that are too long", async () => {
    const owner = await signup(ctx.app);
    await provider(owner, alpha, { standard: "alpha-chat", speech: "alpha-tts" }, { voice: "v-1" });
    expect((await readAloud(owner, "x".repeat(4001))).json().error).toBe("validation_failed");
    const student = await addUser(ctx.app, owner, "student");
    expect((await call(student, "GET", "/v1/me/read-aloud")).json()).toEqual({
      available: false,
      whose: "organisation",
      reason: "ai_not_offered",
    });
    expect((await readAloud(student, "Hallo")).statusCode).toBe(403);
  });

  it("reads with the platform's voice for platform accounts and the platform's own learners", async () => {
    expect((await call(operator, "GET", "/v1/me/read-aloud")).json()).toEqual({
      available: false,
      whose: "platform",
      reason: "no_voice",
    });
    const owner = await signup(ctx.app);
    await provider(owner, alpha, { standard: "alpha-chat", speech: "alpha-tts" }, { voice: "v-1" });
    const learner = await addUser(ctx.app, owner, "student");
    await ctx.services.sql`update users set external = true where id = ${learner.user.id}`;
    const p = await platformProvider(beta, { standard: "beta-chat", speech: "beta-tts" }, "v-2");
    await platformRouting(true, { "chat.default": [p], "speech.narration": [p] });
    try {
      expect((await call(operator, "GET", "/v1/me/read-aloud")).json()).toEqual({
        available: true,
        whose: "platform",
        reason: null,
      });
      expect((await readAloud(operator, "Hallo")).rawPayload.toString()).toBe("ID3 beta reads in v-2");
      expect((await readAloud(learner, "Hallo")).rawPayload.toString()).toBe("ID3 beta reads in v-2");
      // Staff of the organisation keep to its own.
      expect((await readAloud(owner, "Hallo")).rawPayload.toString()).toMatch(/^ID3 alpha/);
    } finally {
      await platformRouting(false, { "chat.default": [p] });
    }
  });
});
