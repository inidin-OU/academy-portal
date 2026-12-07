import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, MyVoiceView, SpeechLanguagesView } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Which server read what, in which voice. */
const seen: { server: string; voice?: string; text?: string }[] = [];

/**
 * A speech server: `mistral` lists German, French and English voices (none Estonian or Finnish) and
 * answers as Mistral's API does; `openai` is an own OpenAI-compatible server.
 */
function speechServer(name: string, dialect: "openai" | "mistral"): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = req.url ?? "";
      const json = (v: unknown, status = 200) => (
        res.writeHead(status, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      if (path.endsWith("/models")) return json({ data: [{ id: `${name}-chat` }, { id: `${name}-tts` }] });
      if (path.startsWith("/v2/audio/voices")) {
        return json({
          data: [
            { id: "uuid-1", slug: "voice_481", name: "Heidi", languages: ["de"] },
            { id: "uuid-3", slug: "voice_592", name: "Marie", languages: ["fr"] },
            { id: "uuid-4", slug: "en_paul_neutral", name: "Paul - Neutral", languages: ["en_us"] },
          ],
          next_page_token: null,
        });
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as {
        model?: string;
        voice?: string;
        voice_id?: string;
        input?: string;
      };
      if (path.endsWith("/audio/speech")) {
        const voice = dialect === "mistral" ? body.voice_id : body.voice;
        seen.push({ server: name, voice, text: body.input });
        const audio = Buffer.from(`ID3 audio from ${name} in ${voice}`);
        if (dialect === "mistral") return json({ audio_data: audio.toString("base64") });
        res.writeHead(200, { "content-type": "audio/mpeg" });
        return res.end(audio);
      }
      json({
        model: body.model,
        choices: [{ message: { content: "pong" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });
    });
  });
}

let mistral: Server;
let own: Server;
let ctx: TestContext;
const url = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

beforeAll(async () => {
  mistral = speechServer("mistral", "mistral");
  own = speechServer("own", "openai");
  await Promise.all([mistral, own].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
  ctx = await createTestApp({
    ai: { ...loadConfig().ai, fallback: null },
  });
}, 60_000);
afterAll(async () => {
  await ctx.close();
  mistral.close();
  own.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const languages = async (u: AuthResponse) =>
  (await call(u, "GET", "/v1/admin/ai/speech-languages")).json() as SpeechLanguagesView;
const reads = (v: SpeechLanguagesView, code: string) => v.languages.find((l) => l.code === code)!;
const voice = async (u: AuthResponse) => (await call(u, "GET", "/v1/me/voice")).json() as MyVoiceView;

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

describe("the assistants' language by speech provider (ADR 0238)", () => {
  it("speaks the portal language where a provider reads it, else English, and says so", async () => {
    const owner = await signup(ctx.app);
    const chat = await provider(owner, own, { standard: "own-chat" });

    // No speech output: nothing is read, so the assistants write in every language.
    const silent = await languages(owner);
    expect(silent.speech).toBe(false);
    expect(silent.languages.map((l) => l.code)).toEqual(["en", "de", "fr", "es", "it", "et"]);
    await ctx.services.sql`update users set locale = 'et' where id = ${owner.user.id}`;
    expect(await voice(owner)).toMatchObject({ available: false, language: "et", wanted: "et", fallback: false });

    // Mistral only: its ready voices (German); never Estonian.
    const m = await provider(
      owner,
      mistral,
      { speech: "voxtral-mini-tts-3-0" },
      { vendor: "mistral", apiKey: "mistral-test-key-123", voice: "voice_481" },
    );
    const onMistral = await languages(owner);
    expect(onMistral.speech).toBe(true);
    expect(reads(onMistral, "de")).toEqual({ code: "de", reads: true, vendors: ["mistral"] });
    expect(reads(onMistral, "et")).toEqual({ code: "et", reads: false, vendors: [] });
    expect(await voice(owner)).toMatchObject({ available: true, language: "en", wanted: "et", fallback: true });

    // A German speaker keeps German.
    await ctx.services.sql`update users set locale = 'de' where id = ${owner.user.id}`;
    expect(await voice(owner)).toMatchObject({ language: "de", wanted: "de", fallback: false });

    // An own OpenAI-compatible server after Mistral reads Estonian: the assistants speak it, and an
    // Estonian passage goes to that server first, though Mistral comes first in the order.
    const o = await provider(owner, own, { speech: "own-tts" }, { voice: "alloy" });
    const routed = await call(owner, "PUT", "/v1/admin/ai/routing", {
      routes: { "chat.default": [chat], "speech.narration": [m], "speech.companion": [m, o] },
    });
    expect(routed.statusCode, routed.body).toBe(200);
    expect(reads(await languages(owner), "et")).toEqual({ code: "et", reads: true, vendors: ["compatible"] });
    await ctx.services.sql`update users set locale = 'et' where id = ${owner.user.id}`;
    expect(await voice(owner)).toMatchObject({ language: "et", wanted: "et", fallback: false, vendor: "compatible" });
    const estonian = await call(owner, "POST", "/v1/mentor/speech", { text: "Tere hommikust", language: "et" });
    expect(estonian.statusCode, estonian.body).toBe(200);
    expect(seen.at(-1)).toMatchObject({ server: "own", text: expect.stringContaining("Tere hommikust") });
    // German still goes to Mistral, the first in the order.
    await ctx.services.sql`update users set locale = 'de' where id = ${owner.user.id}`;
    expect((await call(owner, "POST", "/v1/mentor/speech", { text: "Guten Morgen" })).statusCode).toBe(200);
    expect(seen.at(-1)).toMatchObject({ server: "mistral", voice: "voice_481" });
  });
});
