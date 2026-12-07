import { createPublicAiTestApp } from "./public-fixtures.js";
// The conversation mode of the companion and Azure AI Speech. One part of the voice conversation tests; real time
// is in voice-conversation-realtime.test.ts.
import { spokenAiNotice } from "../src/ai/spoken-notice.js";
import { operatorSettings } from "../src/operator/operator.js";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, MentorStreamEvent } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { bearer, operatorSession, signup, uniqueSlug, type TestContext } from "./helpers.js";

/** What the fake servers were asked: path and a few headers or fields. */
const seen: { path: string; body: string; headers: Record<string, string | string[] | undefined> }[] = [];
const ANSWER =
  "Ein Service gibt einer Gruppe von Pods eine feste Adresse. Er verteilt die Anfragen auf alle Pods. **Fertig**.";

/**
 * One fake for everything: an OpenAI-compatible server (chat, recognition, speech, voices, realtime
 * client secrets, Mistral client sessions) and Azure AI Speech's REST paths.
 */
function fake(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = req.url ?? "";
      const raw = Buffer.concat(chunks);
      seen.push({ path, body: raw.toString("latin1"), headers: req.headers });
      const json = (v: unknown, status = 200) => (
        res.writeHead(status, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      // Azure AI Speech.
      if (path.startsWith("/sts/v1.0/issueToken"))
        return (res.writeHead(200, { "content-type": "text/plain" }), res.end("token"));
      if (path.startsWith("/tts/cognitiveservices/voices/list"))
        return json([
          { ShortName: "de-DE-KatjaNeural", LocalName: "Katja", Locale: "de-DE" },
          { ShortName: "en-GB-SoniaNeural", LocalName: "Sonia", Locale: "en-GB" },
        ]);
      if (path.startsWith("/tts/cognitiveservices/v1"))
        return (res.writeHead(200, { "content-type": "audio/mpeg" }), res.end(Buffer.from("ID3 azure")));
      if (path.startsWith("/stt/speech/recognition/conversation/cognitiveservices/v1")) {
        if (req.headers["pronunciation-assessment"]) {
          return json({
            RecognitionStatus: "Success",
            Duration: 30_000_000,
            NBest: [
              {
                Display: "Hello world.",
                AccuracyScore: 91.4,
                FluencyScore: 80,
                CompletenessScore: 100,
                PronScore: 86.2,
                Words: [
                  { Word: "hello", AccuracyScore: 98, ErrorType: "None" },
                  {
                    Word: "world",
                    AccuracyScore: 55,
                    ErrorType: "Mispronunciation",
                    Phonemes: [{ Phoneme: "w", AccuracyScore: 40 }],
                  },
                ],
              },
            ],
          });
        }
        return json({
          RecognitionStatus: "Success",
          Offset: 0,
          Duration: 20_000_000,
          NBest: [{ Display: "Gesagt bei Azure." }],
        });
      }
      // OpenAI-compatible.
      if (path.endsWith("/models"))
        return json({
          data: [{ id: "fake-chat" }, { id: "fake-whisper" }, { id: "fake-tts" }, { id: "gpt-realtime-mini" }],
        });
      if (path.endsWith("/audio/transcriptions"))
        return json({ duration: 3, segments: [{ start: 0, end: 3, text: " Was ist ein Service?" }] });
      if (path.endsWith("/audio/voices")) return json({ items: [{ id: "v-1", name: "Heidi", languages: ["de"] }] });
      if (path.endsWith("/audio/speech"))
        return (res.writeHead(200, { "content-type": "audio/mpeg" }), res.end(Buffer.from("ID3 sentence")));
      if (path.endsWith("/realtime/client_secrets"))
        return json({ value: "ek_test", expires_at: Math.floor(Date.now() / 1000) + 600 });
      if (path.endsWith("/client/sessions"))
        return json(
          {
            object: "client.session",
            client_secret: { value: "rt_test", expires_at: new Date(Date.now() + 900_000).toISOString() },
          },
          201,
        );
      const body = JSON.parse(raw.toString("utf8") || "{}") as { stream?: boolean };
      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (const piece of ANSWER.match(/.{1,20}/g)!)
          res.write(`data: ${JSON.stringify({ model: "fake-chat", choices: [{ delta: { content: piece } }] })}\n\n`);
        res.write(
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 6 } })}\n\n`,
        );
        return res.end("data: [DONE]\n\n");
      }
      json({
        model: "fake-chat",
        choices: [{ message: { content: "pong" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });
    });
  });
}

let server: Server;
let ctx: TestContext;
let operator: AuthResponse;
const url = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

beforeAll(async () => {
  server = fake();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const opsSlug = uniqueSlug("ops");
  ctx = await createPublicAiTestApp({ ai: { ...loadConfig().ai, fallback: null } });
  operator = await operatorSession(ctx, `owner@${opsSlug}.test`);
}, 60_000);
afterAll(async () => {
  await ctx.services.sql`delete from platform.ai_connections`;
  await ctx.services.sql`delete from platform.ai_scope_settings`;
  await ctx.close();
  server.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const wav = (seconds = 2) => Buffer.concat([Buffer.from("RIFF....WAVEfmt "), Buffer.alloc(28 + seconds * 32_000, 1)]);
const audio = (u: AuthResponse, path: string, body = wav()) =>
  ctx.app.inject({
    method: "POST",
    url: path,
    headers: { ...bearer(u.token), "content-type": "audio/wav" },
    payload: body,
  });
const events = (body: string) =>
  body
    .split("\n\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent);

async function provider(u: AuthResponse, models: Record<string, string>, extra: object = {}) {
  const made = await call(u, "POST", "/v1/admin/ai/connections", {
    vendor: "compatible",
    endpoint: url(),
    models,
    ...extra,
  });
  expect(made.statusCode, made.body).toBe(201);
  return made.json().id as string;
}

/** An organisation with a companion that hears and speaks. */
async function speakingOrg() {
  const owner = await signup(ctx.app);
  await provider(owner, { standard: "fake-chat", transcription: "fake-whisper", speech: "fake-tts" }, { voice: "v-1" });
  const conversation = (await call(owner, "POST", "/v1/mentor/conversations", {})).json().conversation as {
    id: string;
  };
  return { owner, conversation };
}

describe("the conversation mode (ADR 0202)", () => {
  it("hears a turn, answers in writing and sentence by sentence as speech, and counts the minutes", async () => {
    const { owner, conversation } = await speakingOrg();
    const before = (await call(owner, "GET", "/v1/me/dictation")).json();
    expect(before).toMatchObject({
      available: true,
      autoSend: false,
      minutes: { limit: null, used: 0 },
      realtime: false,
      agent: false,
      vendors: ["compatible"],
    });

    const heard = await audio(owner, "/v1/me/dictation?purpose=dialog");
    expect(heard.json()).toEqual({ text: "Was ist ein Service?" });
    const [usage] = await ctx.services.sql<
      { feature: string; purpose: string }[]
    >`select feature, purpose from ai_usage where user_id = ${owner.user.id} order by id desc limit 1`;
    expect(usage).toMatchObject({ feature: "voice_heard", purpose: "transcription.dialog" });

    const res = await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/messages`, {
      text: "Was ist ein Service?",
      voice: true,
    });
    expect(res.statusCode).toBe(200);
    const evs = events(res.body);
    const text = evs
      .filter((e) => e.type === "delta")
      .map((e) => (e as { text: string }).text)
      .join("");
    expect(text).toBe(ANSWER);
    const audios = evs.filter((e): e is Extract<MentorStreamEvent, { type: "audio" }> => e.type === "audio");
    // Three sentences, in order, without the markdown.
    expect(audios.map((a) => a.seq)).toEqual([0, 1, 2]);
    expect(Buffer.from(audios[0]!.data, "base64").toString()).toBe("ID3 sentence");
    const spoken = seen
      .filter((s) => s.path.endsWith("/audio/speech"))
      .slice(-3)
      .map((s) => JSON.parse(s.body).input as string);
    expect(spoken).toEqual([
      "Ein Service gibt einer Gruppe von Pods eine feste Adresse.",
      "Er verteilt die Anfragen auf alle Pods.",
      "Fertig.",
    ]);
    // The answer was asked for listening.
    const chat = seen.filter((s) => s.path.endsWith("/chat/completions") && s.body.includes('"stream":true')).at(-1)!;
    expect(chat.body).toContain("hears your answer read aloud");
    // A spoken conversation opens with the AI saying that it is one (ADR 0321): asked of the model at the first voice turn.
    expect(chat.body).toContain("<opening>");
    // Without a mascot it introduces itself as the AI learning assistant of the product (ADR 0368).
    const product = (await operatorSettings(ctx.services.sql)).productName;
    expect(chat.body).toContain(spokenAiNotice("en", { name: null, product }).replaceAll('"', '\\"'));
    expect(chat.body).not.toContain("not a person");
    expect(evs.findIndex((e) => e.type === "done")).toBeGreaterThan(-1);
    const [spokenUsage] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from ai_usage where user_id = ${owner.user.id} and feature = 'voice_spoken'`;
    expect(spokenUsage!.n).toBe(3);
    const after = (await call(owner, "GET", "/v1/me/dictation")).json();
    expect(after.minutes.used).toBeGreaterThan(0);

    // Talked over: the next answer is not spoken past the stop.
    expect((await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/voice/stop`)).statusCode).toBe(204);
    // In the portal language of the person's profile, also when the recognition handed on another (ADR 0208).
    await ctx.services.sql`update users set locale = 'de' where id = ${owner.user.id}`;
    await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/messages`, {
      text: "What is a pod?",
      voice: true,
    });
    const next = seen.filter((s) => s.path.endsWith("/chat/completions") && s.body.includes('"stream":true')).at(-1)!;
    expect(next.body).toContain("The learner uses the portal in German. Answer in German");
  });

  it("stops speaking when today's minutes are used, and refuses to listen", async () => {
    const { owner, conversation } = await speakingOrg();
    expect((await call(owner, "PUT", "/v1/admin/voice-minutes", { perPerson: 0 })).json()).toEqual({ perPerson: 0 });
    expect((await call(owner, "GET", "/v1/admin/voice-minutes")).json()).toEqual({ perPerson: 0 });
    expect((await audio(owner, "/v1/me/dictation?purpose=dialog")).json().error).toBe("voice_minutes");
    // Plain dictation is not counted in minutes.
    expect((await audio(owner, "/v1/me/dictation")).statusCode).toBe(200);
    const res = await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/messages`, {
      text: "Hallo",
      voice: true,
    });
    const evs = events(res.body);
    expect(evs.some((e) => e.type === "audio")).toBe(false);
    expect(evs).toContainEqual({ type: "voice_off", reason: "minutes" });
    expect(evs.some((e) => e.type === "done")).toBe(true);
  });

  it("keeps the choice to send right after dictating with the person", async () => {
    const { owner } = await speakingOrg();
    expect((await call(owner, "PUT", "/v1/me/dictation/settings", { autoSend: true })).json()).toEqual({
      autoSend: true,
    });
    expect((await call(owner, "GET", "/v1/me/dictation")).json().autoSend).toBe(true);
    expect((await call(operator, "PUT", "/v1/me/dictation/settings", { autoSend: true })).statusCode).toBe(200);
    expect((await call(operator, "GET", "/v1/me/dictation")).json()).toMatchObject({
      autoSend: true,
      minutes: { limit: 12 },
    });
  });

  it("counts speech in an organisation's budget in euros", async () => {
    const { owner } = await speakingOrg();
    // The admin console sets the budget on the organisation.
    await ctx.services
      .sql`update tenants set ai_daily_token_budget = null, ai_daily_budget_eur = 0.01 where id = ${owner.user.tenantId}`;
    await ctx.services.sql`
      insert into ai_usage (tenant_id, user_id, feature, provider, model, latency_ms, purpose, cost_eur)
      values (${owner.user.tenantId}, ${owner.user.id}, 'voice_spoken', 'compatible', 'fake-tts', 0, 'speech.companion', 0.05)
    `;
    expect((await call(owner, "POST", "/v1/me/read-aloud", { text: "Hallo" })).json().error).toBe("budget_exhausted");
  });
});

describe("Azure AI Speech (ADR 0202)", () => {
  it("hears, speaks with SSML and assesses pronunciation per word and sound", async () => {
    const owner = await signup(ctx.app);
    // Azure has no language models.
    const noChat = await call(owner, "POST", "/v1/admin/ai/connections", {
      vendor: "azure",
      apiKey: "azure-key-123",
      endpoint: url(),
      models: { standard: "x" },
    });
    expect(noChat.json().error).toBe("validation_failed");
    const listed = await call(owner, "POST", "/v1/admin/ai/models/list", {
      kind: "pronunciation",
      vendor: "azure",
      apiKey: "azure-key-123",
      endpoint: url(),
    });
    expect(listed.json()).toEqual({ models: [{ id: "pronunciation-assessment" }], listed: true });
    const voices = await call(owner, "POST", "/v1/admin/ai/voices/list", {
      vendor: "azure",
      apiKey: "azure-key-123",
      endpoint: url(),
    });
    expect(voices.json().voices.map((v: { id: string }) => v.id)).toEqual(["de-DE-KatjaNeural", "en-GB-SoniaNeural"]);
    const made = await call(owner, "POST", "/v1/admin/ai/connections", {
      vendor: "azure",
      apiKey: "azure-key-123",
      endpoint: url(),
      voice: "de-DE-KatjaNeural",
      models: { transcription: "speech-to-text", speech: "neural-tts", pronunciation: "pronunciation-assessment" },
      prices: { pronunciation: { input: 0.6, output: null } },
    });
    expect(made.statusCode, made.body).toBe(201);
    expect(
      seen.some(
        (s) => s.path.startsWith("/sts/v1.0/issueToken") && s.headers["ocp-apim-subscription-key"] === "azure-key-123",
      ),
    ).toBe(true);
    const tts = seen.filter((s) => s.path.startsWith("/tts/cognitiveservices/v1")).at(-1)!;
    expect(tts.body).toContain('<voice name="de-DE-KatjaNeural">');
    expect(tts.headers["x-microsoft-outputformat"]).toBe("audio-24khz-48kbitrate-mono-mp3");

    // A language model elsewhere for the AI as a whole; dictation through Azure.
    await provider(owner, { standard: "fake-chat" });
    expect((await audio(owner, "/v1/me/dictation?language=de")).json()).toEqual({ text: "Gesagt bei Azure." });
    expect(seen.filter((s) => s.path.startsWith("/stt/")).at(-1)!.path).toContain("language=de-DE");

    const assessed = await audio(
      owner,
      `/v1/me/pronunciation?language=en-US&text=${encodeURIComponent("Hello world")}`,
    );
    expect(assessed.statusCode, assessed.body).toBe(200);
    expect(assessed.json()).toMatchObject({
      heard: "Hello world.",
      understood: true,
      detail: "azure",
      scores: { overall: 86, accuracy: 91, fluency: 80, completeness: 100, prosody: null },
      words: [
        { word: "hello", accuracy: 98, error: "none" },
        { word: "world", accuracy: 55, error: "mispronunciation", sounds: [{ sound: "w", accuracy: 40 }] },
      ],
    });
    const header = JSON.parse(
      Buffer.from(
        String(seen.filter((s) => s.path.startsWith("/stt/")).at(-1)!.headers["pronunciation-assessment"]),
        "base64",
      ).toString(),
    );
    expect(header).toMatchObject({
      ReferenceText: "Hello world",
      GradingSystem: "HundredMark",
      Granularity: "Phoneme",
      EnableProsodyAssessment: "True",
    });
    const [usage] = await ctx.services.sql<
      { feature: string; costEur: string }[]
    >`select feature, cost_eur from ai_usage where user_id = ${owner.user.id} and feature = 'pronunciation'`;
    expect(Number(usage!.costEur)).toBeCloseTo(0.03, 5);
  });

  it("says only which words were heard where no pronunciation assessment is set up", async () => {
    const { owner } = await speakingOrg();
    const res = await audio(owner, `/v1/me/pronunciation?language=de&text=${encodeURIComponent("Was ist ein Pod?")}`);
    expect(res.json()).toMatchObject({
      heard: "Was ist ein Service?",
      understood: false,
      detail: "heard",
      scores: { completeness: 75 },
      words: [
        { word: "Was", error: "none" },
        { word: "ist", error: "none" },
        { word: "ein", error: "none" },
        { word: "Pod?", error: "omission" },
      ],
    });
  });
});
