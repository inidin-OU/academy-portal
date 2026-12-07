import { createPublicAiTestApp } from "./public-fixtures.js";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AiModelRole, AiPurpose, AuthResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { AiKeys, inScope, insertConnection, saveRoutes, saveScopeSettings, setModel } from "../src/ai/connections.js";
import { addUser, bearer, operatorSession, signup, uniqueSlug, type TestContext } from "./helpers.js";

/** Which server was asked to transcribe, with which model and language. */
const heard: { server: string; model?: string; language?: string }[] = [];
/** The language the recognition says it handed the text back in (Whisper names it). */
let reported: string | undefined;
/** The language model fails to translate, so DeepL steps in. */
let translatorDown = false;
const KEY = "dl-dictation-key-1:fx";

/** An OpenAI-compatible server with a language model and speech recognition. */
function speechServer(name: string): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = req.url ?? "";
      const json = (v: unknown, status = 200) => (
        res.writeHead(status, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      if (path.endsWith("/models")) return json({ data: [{ id: `${name}-chat` }, { id: `${name}-whisper` }] });
      if (path.endsWith("/audio/transcriptions")) {
        const form = Buffer.concat(chunks).toString("latin1");
        heard.push({
          server: name,
          model: /name="model"\r\n\r\n([\w.-]+)/.exec(form)?.[1],
          language: /name="language"\r\n\r\n([\w-]+)/.exec(form)?.[1],
        });
        return json({
          duration: 3,
          language: reported,
          segments: [
            { start: 0, end: 2, text: ` Bitte erkläre` },
            { start: 2, end: 3, text: `  Kubernetes bei ${name}. ` },
          ],
        });
      }
      const asked = Buffer.concat(chunks).toString("utf8");
      if (asked.includes("You translate what a person said")) {
        if (translatorDown) return json({ error: { message: "down" } }, 500);
        const into = / into (\w+)\./.exec(asked)?.[1];
        return json({
          choices: [{ message: { content: JSON.stringify({ text: `${into} von ${name}` }) }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        });
      }
      json({
        choices: [{ message: { content: "pong" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });
    });
  });
}

/** DeepL: the text with the target in front. */
function fakeDeepL(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const json = (status: number, data: unknown) => (
        res.writeHead(status, { "content-type": "application/json" }),
        res.end(JSON.stringify(data))
      );
      if (req.headers.authorization !== `DeepL-Auth-Key ${KEY}`) return json(403, { message: "wrong key" });
      if (req.url === "/v2/usage") return json(200, { character_count: 0, character_limit: 500000 });
      if (req.url === "/v2/translate") {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        return json(200, {
          translations: body.text.map((t: string) => ({
            detected_source_language: body.source_lang ?? "EN",
            text: `${body.target_lang}: ${t}`,
          })),
        });
      }
      json(404, { message: "not found" });
    });
  });
}

let alpha: Server;
let beta: Server;
let deepl: Server;
let ctx: TestContext;
let operator: AuthResponse;
const url = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

beforeAll(async () => {
  alpha = speechServer("alpha");
  beta = speechServer("beta");
  deepl = fakeDeepL();
  await Promise.all([alpha, beta, deepl].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
  const opsSlug = uniqueSlug("ops");
  ctx = await createPublicAiTestApp({
    ai: { ...loadConfig().ai, fallback: null },
    deeplUrl: url(deepl),
  });
  operator = await operatorSession(ctx, `owner@${opsSlug}.test`);
}, 60_000);
afterAll(async () => {
  // The test database is shared: the next files expect no platform AI settings.
  await ctx.services.sql`delete from platform.ai_connections`;
  await ctx.services.sql`delete from platform.ai_scope_settings`;
  await ctx.close();
  alpha.close();
  beta.close();
  deepl.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });
/** A few seconds of speech, as the web app sends it. */
const speak = (
  u: AuthResponse,
  query = "",
  audio = Buffer.concat([Buffer.from("RIFF....WAVEfmt "), Buffer.alloc(4000, 1)]),
  headers: Record<string, string> = {},
) =>
  ctx.app.inject({
    method: "POST",
    url: `/v1/me/dictation${query}`,
    headers: { ...bearer(u.token), "content-type": "audio/wav", ...headers },
    payload: audio,
  });

async function provider(u: AuthResponse, server: Server, models: Record<string, string>) {
  const made = await call(u, "POST", "/v1/admin/ai/connections", {
    vendor: "compatible",
    endpoint: url(server),
    models,
    prices: { transcription: { input: 0.6, output: null } },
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

describe("dictation into the AI's input fields (ADR 0193)", () => {
  it("turns speech into text with the organisation's speech recognition, and records its cost", async () => {
    const owner = await signup(ctx.app);
    await provider(owner, alpha, { standard: "alpha-chat" });
    expect((await call(owner, "GET", "/v1/me/dictation")).json()).toMatchObject({
      available: false,
      whose: "organisation",
      reason: "no_speech_recognition",
    });
    expect((await speak(owner)).json().error).toBe("speech_not_connected");

    // Dictation takes the video transcripts' providers until it has its own.
    const b = await provider(owner, beta, { standard: "beta-chat", transcription: "beta-whisper" });
    expect((await call(owner, "GET", "/v1/me/dictation")).json()).toMatchObject({
      available: true,
      whose: "organisation",
      reason: null,
    });
    await ctx.services.sql`update users set locale = 'de' where id = ${owner.user.id}`;
    const said = await speak(owner);
    expect(said.statusCode, said.body).toBe(200);
    expect(said.json()).toEqual({ text: "Bitte erkläre Kubernetes bei beta." });
    expect(heard.at(-1)).toMatchObject({ server: "beta", model: "beta-whisper", language: "de" });
    // A language named for the dictation goes before the profile's.
    expect((await speak(owner, "?language=en-GB")).statusCode).toBe(200);
    expect(heard.at(-1)).toMatchObject({ language: "en" });
    expect((await speak(owner, "?language=Deutsch")).json().error).toBe("validation_failed");

    const [usage] = await ctx.services.sql<
      { feature: string; purpose: string; connectionId: string; costEur: string }[]
    >`
      select feature, purpose, connection_id, cost_eur from ai_usage where user_id = ${owner.user.id} order by id desc limit 1
    `;
    expect(usage).toMatchObject({ feature: "dictation", purpose: "transcription.dictation", connectionId: b });
    expect(Number(usage!.costEur)).toBeCloseTo(0.03, 5);

    // Its own provider, once it has one.
    const a2 = await provider(owner, alpha, { standard: "alpha-chat", transcription: "alpha-whisper" });
    const routes = (await call(owner, "GET", "/v1/admin/ai")).json().ai.routes;
    expect(
      (await call(owner, "PUT", "/v1/admin/ai/routing", { routes: { ...routes, "transcription.dictation": [a2] } }))
        .statusCode,
    ).toBe(200);
    expect((await speak(owner)).json().text).toBe("Bitte erkläre Kubernetes bei alpha.");
  });

  it("refuses what isn't audio, and learners their organisation offers no AI", async () => {
    const owner = await signup(ctx.app);
    await provider(owner, alpha, { standard: "alpha-chat", transcription: "alpha-whisper" });
    expect((await speak(owner, "", Buffer.from("too short"))).statusCode).toBe(415);
    const text = await ctx.app.inject({
      method: "POST",
      url: "/v1/me/dictation",
      headers: { ...bearer(owner.token), "content-type": "application/json" },
      payload: { audio: "x" },
    });
    expect(text.statusCode).toBe(415);

    const student = await addUser(ctx.app, owner, "student");
    expect((await call(student, "GET", "/v1/me/dictation")).json()).toMatchObject({
      available: false,
      whose: "organisation",
      reason: "ai_not_offered",
    });
    expect((await speak(student)).statusCode).toBe(403);
  });

  it("listens with the platform's speech recognition for platform accounts and the platform's own learners", async () => {
    expect((await call(operator, "GET", "/v1/me/dictation")).json()).toMatchObject({
      available: false,
      whose: "platform",
      reason: "no_speech_recognition",
    });
    const owner = await signup(ctx.app);
    // The organisation's own recognition is not the platform learners'.
    await provider(owner, alpha, { standard: "alpha-chat", transcription: "alpha-whisper" });
    const learner = await addUser(ctx.app, owner, "student");
    await ctx.services.sql`update users set external = true where id = ${learner.user.id}`;
    expect((await call(learner, "GET", "/v1/me/dictation")).json()).toMatchObject({
      available: false,
      whose: "platform",
      reason: "no_speech_recognition",
    });

    const p = await platformProvider(beta, { standard: "beta-chat", transcription: "beta-whisper" });
    await platformRouting(true, { "chat.default": [p], "transcription.media": [p] });
    try {
      expect((await call(operator, "GET", "/v1/me/dictation")).json()).toMatchObject({
        available: true,
        whose: "platform",
        reason: null,
      });
      expect((await speak(operator)).json()).toEqual({ text: "Bitte erkläre Kubernetes bei beta." });
      expect((await speak(learner)).json().text).toBe("Bitte erkläre Kubernetes bei beta.");
      const [usage] = await ctx.services.sql<
        { provider: string }[]
      >`select provider from ai_usage where user_id = ${learner.user.id} and feature = 'dictation'`;
      expect(usage!.provider).toBe("platform:compatible");
      // Staff of the organisation keep to its own.
      expect((await speak(owner)).json().text).toBe("Bitte erkläre Kubernetes bei alpha.");
    } finally {
      await platformRouting(false, { "chat.default": [p] });
    }
  });

  it("hears in the portal language and puts what comes back in another language into it (ADR 0208)", async () => {
    const owner = await signup(ctx.app);
    await provider(owner, beta, { standard: "beta-chat", transcription: "beta-whisper" });
    const [row] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from users where id = ${owner.user.id}`;
    const account = row!.accountId;
    await ctx.services.sql`update users set locale = null where id = ${owner.user.id}`;
    await ctx.services.sql`update accounts set locale = null where id = ${account}`;
    const browser = { "accept-language": "pt-BR,de-DE;q=0.9,en;q=0.8" };
    try {
      // Nothing saved: the first of the browser's languages the portal speaks.
      expect((await speak(owner, "", undefined, browser)).json()).toEqual({
        text: "Bitte erkläre Kubernetes bei beta.",
      });
      expect(heard.at(-1)).toMatchObject({ language: "de" });
      expect((await speak(owner)).statusCode).toBe(200);
      expect(heard.at(-1)).toMatchObject({ language: "en" });
      // The account's language, when the organisation's user has none.
      await ctx.services.sql`update accounts set locale = 'fr' where id = ${account}`;
      expect((await speak(owner, "", undefined, browser)).statusCode).toBe(200);
      expect(heard.at(-1)).toMatchObject({ language: "fr" });
      await ctx.services.sql`update users set locale = 'de' where id = ${owner.user.id}`;

      // The recognition hands German speech back in English: the organisation's model puts it into German.
      reported = "english";
      expect((await speak(owner)).json()).toEqual({ text: "German von beta", heardIn: "en" });
      const [usage] = await ctx.services.sql<{ feature: string; purpose: string }[]>`
        select feature, purpose from ai_usage where user_id = ${owner.user.id} order by id desc limit 1
      `;
      expect(usage).toMatchObject({ feature: "speech_translation", purpose: "chat.translate" });
      // The language it should be in: nothing to do.
      reported = "german";
      expect((await speak(owner)).json()).toEqual({ text: "Bitte erkläre Kubernetes bei beta." });
      // A language asked for (a course's practice) stays as heard.
      reported = "english";
      expect((await speak(owner, "?language=es")).json()).toEqual({ text: "Bitte erkläre Kubernetes bei beta." });

      // The model fails: DeepL, once the organisation connected it; without it the text stays as heard.
      translatorDown = true;
      expect((await speak(owner)).json()).toEqual({ text: "Bitte erkläre Kubernetes bei beta." });
      expect((await call(owner, "PUT", "/v1/admin/integrations/deepl", { apiKey: KEY })).statusCode).toBe(200);
      expect((await speak(owner)).json()).toEqual({ text: "DE: Bitte erkläre Kubernetes bei beta.", heardIn: "en" });
    } finally {
      reported = undefined;
      translatorDown = false;
    }
  });
});
