// Real-time recognition and speech-to-speech through our relay, and the spoken AI notice. One part of the voice
// conversation tests (see voice-conversation.test.ts).
import { SPOKEN_NOTICE_LANGUAGES, spokenAiNotice, spokenNoticeBlock } from "../src/ai/spoken-notice.js";
import { operatorSettings } from "../src/operator/operator.js";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { pgRelayStore, readTicket } from "@academy/relay-protocol";
import { loadConfig } from "../src/config.js";
import { chargeRelaySessions } from "../src/relay/sessions.js";
import { WITHHELD_ANSWER } from "../src/modules/mentor/history-access.js";
import { citedCourseHistory } from "./voice-history-fixtures.js";
import {
  addUser,
  approveLive,
  bearer,
  createTestApp,
  offerAiToLearners,
  operatorSession,
  relayNode,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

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
      const feedback = raw.toString("utf8").includes("You read a practice conversation");
      json({
        model: "fake-chat",
        choices: [
          {
            message: {
              content: feedback ? JSON.stringify({ good: ["Clear greeting"], practise: [], words: [] }) : "pong",
            },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });
    });
  });
}

let server: Server;
let ctx: TestContext;
// oxlint-disable-next-line eslint/no-unused-vars -- set in beforeAll; this part needs no operator.
let operator: AuthResponse;
const url = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

beforeAll(async () => {
  server = fake();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const opsSlug = uniqueSlug("ops");
  ctx = await createTestApp({ ai: { ...loadConfig().ai, fallback: null } });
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

describe("real time (ADR 0202)", () => {
  it("mints short-lived sessions for real-time recognition and speech-to-speech, and keeps the spoken exchange", async () => {
    const { owner, conversation } = await speakingOrg();
    expect((await call(owner, "POST", "/v1/me/voice/realtime-recognition")).json().error).toBe(
      "realtime_not_connected",
    );
    expect((await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/voice-agent`)).json().error).toBe(
      "agent_not_connected",
    );

    const m = await provider(
      owner,
      { transcription: "voxtral-mini-transcribe-2" },
      { vendor: "mistral", apiKey: "mistral-key-123" },
    );
    const o = await provider(owner, { voice: "gpt-realtime-mini" }, { vendor: "openai", apiKey: "openai-key-123" });
    const routes = (await call(owner, "GET", "/v1/admin/ai")).json().ai.routes;
    const routed = await call(owner, "PUT", "/v1/admin/ai/routing", {
      routes: { ...routes, "transcription.realtime": [m], "voice.agent": [o] },
    });
    expect(routed.statusCode, routed.body).toBe(200);
    // Set up, but closed until the organisation approved its providers for live use (ADR 0311).
    const mints = () =>
      seen.filter((x) => x.path.endsWith("/client/sessions") || x.path.endsWith("/realtime/client_secrets")).length;
    const before = mints();
    expect((await call(owner, "GET", "/v1/me/dictation")).json()).toMatchObject({
      realtime: false,
      agent: false,
      agentBlocked: {
        reason: "not_approved",
        mode: "live_conversation",
        provider: "openai",
        owner: "organisation",
        recordIn: "portal",
      },
    });
    expect((await call(owner, "POST", "/v1/me/voice/realtime-recognition")).json()).toMatchObject({
      error: "live_provider_not_approved",
      mode: "live_transcription",
      provider: "mistral",
    });
    expect((await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/voice-agent`)).json()).toMatchObject(
      { error: "live_provider_not_approved", mode: "live_conversation", owner: "organisation" },
    );
    expect(mints()).toBe(before);
    await approveLive(ctx.app, owner, "mistral", "live_transcription");
    await approveLive(ctx.app, owner, "openai", "live_conversation");
    // Offered while a relay node of ours carries the session (ADR 0334).
    await relayNode(ctx.services.sql);
    expect((await call(owner, "GET", "/v1/me/dictation")).json()).toMatchObject({
      realtime: true,
      agent: true,
      agentBlocked: null,
    });

    const rt = await call(owner, "POST", "/v1/me/voice/realtime-recognition?language=de");
    expect(rt.json()).toMatchObject({
      model: "voxtral-mini-transcribe-realtime-3",
      language: "de",
      sampleRate: 16000,
      url: "wss://relay.academy.test/v1/session",
    });
    // The browser gets a ticket for our relay, never the provider's secret or address.
    expect(rt.body).not.toContain("rt_test");
    expect(rt.body).not.toContain("/audio/transcriptions/realtime");
    expect(JSON.parse(seen.filter((s) => s.path.endsWith("/client/sessions")).at(-1)!.body)).toMatchObject({
      purpose: "realtime",
      model: "voxtral-mini-transcribe-realtime-3",
    });

    const agent = await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/voice-agent`);
    expect(agent.statusCode, agent.body).toBe(200);
    expect(agent.json()).toMatchObject({
      model: "gpt-realtime-mini",
      sampleRate: 24000,
      url: "wss://relay.academy.test/v1/session",
    });
    expect(agent.body).not.toContain("ek_test");
    expect(agent.body).not.toContain("/realtime?");
    const minted = JSON.parse(seen.filter((s) => s.path.endsWith("/realtime/client_secrets")).at(-1)!.body);
    expect(minted.session).toMatchObject({ type: "realtime", model: "gpt-realtime-mini" });
    // A live conversation (ADR 0235): spoken live, patient about pauses, heard in the person's language (English here).
    expect(minted.session.instructions).toContain("talking with the learner live");
    expect(minted.session.instructions).not.toContain("conversation_so_far");
    // The first words of a live conversation: that an AI speaks (ADR 0321). The server sets them and tells the browser.
    const product = (await operatorSettings(ctx.services.sql)).productName;
    expect(agent.json().notice).toBe(spokenAiNotice("en", { name: null, product }));
    expect(minted.session.instructions).toContain(`<opening>This is the start of a spoken conversation.`);
    expect(minted.session.instructions).toContain(spokenAiNotice("en", { name: null, product }));
    // Spoken directly: no mood line asked for (ADR 0368).
    expect(minted.session.instructions).not.toContain("<<mood");
    expect(minted.session.audio.input).toMatchObject({
      transcription: { model: "gpt-transcribe", language: "en" },
      turn_detection: { type: "semantic_vad", eagerness: "low" },
      noise_reduction: { type: "near_field" },
    });
    // Raw PCM both ways: the relay carries it over the WebSocket API (ADR 0334).
    expect(minted.session.audio.input.format).toEqual({ type: "audio/pcm", rate: 24000 });
    expect(minted.session.audio.output.format).toEqual({ type: "audio/pcm", rate: 24000 });

    expect(
      (
        await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/voice-agent/turns`, {
          said: "Was ist ein Pod?",
          answered: "Die kleinste Einheit.",
        })
      ).statusCode,
    ).toBe(204);
    const kept = (await call(owner, "GET", `/v1/mentor/conversations/${conversation.id}`)).json().conversation
      .messages as { role: string; text: string }[];
    expect(kept.map((x) => [x.role, x.text])).toEqual([
      ["user", "Was ist ein Pod?"],
      ["assistant", "Die kleinste Einheit."],
    ]);

    // The next session (after half an hour, or after turn by turn) takes up the conversation so far.
    const followOn = await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/voice-agent`, {});
    const again = JSON.parse(seen.filter((s) => s.path.endsWith("/realtime/client_secrets")).at(-1)!.body);
    expect(again.session.instructions).toMatch(
      /<conversation_so_far>[\s\S]*Learner: Was ist ein Pod\?\nYou: Die kleinste Einheit\./,
    );
    // A follow-on session of the same conversation goes on without the opening.
    expect(followOn.json().notice).toBeNull();
    expect(again.session.instructions).not.toContain("<opening>");

    // The language partner's rules reach the live session: native pronunciation, no mixing inside a sentence, both languages heard.
    const practice = (await call(owner, "POST", "/v1/mentor/conversations", {})).json().conversation as { id: string };
    const partner = await call(owner, "POST", `/v1/mentor/conversations/${practice.id}/voice-agent`, {
      partner: { language: "fr", level: "A2" },
    });
    expect(partner.json()).toMatchObject({ language: "fr" });
    const spoken = JSON.parse(seen.filter((s) => s.path.endsWith("/realtime/client_secrets")).at(-1)!.body);
    expect(spoken.session.instructions).toContain("Never mix the two languages inside one sentence");
    expect(spoken.session.instructions).toContain("native French pronunciation");
    expect(spoken.session.instructions).not.toContain("⟦fr⟧");
    expect(spoken.session.audio.input.transcription).toEqual({ model: "gpt-transcribe", languages: ["fr", "en"] });
    const exchange = { said: "Bonjour", answered: "Bonjour à vous", practiceRelayId: partner.json().practiceRelayId };
    expect(exchange.practiceRelayId).toBeTypeOf("string");
    const elsewhere = await call(
      owner,
      "POST",
      `/v1/mentor/conversations/${conversation.id}/voice-agent/turns`,
      exchange,
    );
    expect(elsewhere.json().error).toBe("practice_relay_expired");
    expect(
      (await call(owner, "POST", `/v1/mentor/conversations/${practice.id}/voice-agent/turns`, exchange)).statusCode,
    ).toBe(204);
    await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { language_feedback: true } });
    const feedback = await call(owner, "POST", `/v1/mentor/conversations/${practice.id}/partner-feedback`, {
      language: "fr",
    });
    expect(feedback.json()).toMatchObject({ good: ["Clear greeting"] });

    // Recorded against the model the session was made with, with the seconds our relay node measured (ADR 0237, 0358).
    const node = await relayNode(ctx.services.sql);
    const store = pgRelayStore(ctx.services.sql);
    const t = readTicket(agent.json().ticket)!;
    expect(await store.claim(node, t.sessionId, t.hash)).not.toBeNull();
    await store.end(node, t.sessionId, { seconds: 90, framesIn: 3, framesOut: 3, reason: "client_closed" });
    // What the browser reports counts nothing.
    expect(
      (await call(owner, "POST", "/v1/me/voice/usage", { kind: "agent", seconds: 900, model: "gpt-realtime-mini" }))
        .statusCode,
    ).toBe(204);
    await chargeRelaySessions({ sql: ctx.services.sql, redis: ctx.services.redis, router: ctx.services.aiRouter });
    const [usage] = await ctx.services.sql<
      { feature: string; model: string; audioSeconds: string }[]
    >`select feature, model, audio_seconds from ai_usage where user_id = ${owner.user.id} and purpose = 'voice.agent'`;
    expect(usage).toMatchObject({ feature: "voice_agent", model: "gpt-realtime-mini" });
    expect(Number(usage!.audioSeconds)).toBe(90);

    // The set-up shows per provider and model what was used.
    const used = await call(owner, "GET", "/v1/admin/ai/usage?days=7");
    expect(used.statusCode, used.body).toBe(200);
    expect(used.json().days).toBe(7);
    expect(used.json().rows).toContainEqual(
      expect.objectContaining({
        connectionId: o,
        model: "gpt-realtime-mini",
        purpose: "voice.agent",
        calls: 1,
        seconds: 90,
      }),
    );
    expect((await call(owner, "GET", "/v1/me/dictation")).json().minutes.used).toBeGreaterThanOrEqual(1.5);
  });

  it("resumes only the course answers still available in this organisation", async () => {
    const { owner } = await speakingOrg();
    const voice = await provider(
      owner,
      { voice: "gpt-realtime-mini" },
      { vendor: "openai", apiKey: "fixture-voice-key" },
    );
    const routes = (await call(owner, "GET", "/v1/admin/ai")).json().ai.routes;
    expect(
      (await call(owner, "PUT", "/v1/admin/ai/routing", { routes: { ...routes, "voice.agent": [voice] } })).statusCode,
    ).toBe(200);
    await approveLive(ctx.app, owner, "openai", "live_conversation");
    await offerAiToLearners(ctx.app, owner);
    const learner = await addUser(ctx.app, owner, "student");
    const { sql } = ctx.services;
    const { id, courseId, lessonId, lessonAnswer, courseAnswer } = await citedCourseHistory(ctx, owner, learner);
    await relayNode(sql);
    const path = `/v1/mentor/conversations/${id}/voice-agent`;
    const mints = () => seen.filter((s) => s.path.endsWith("/realtime/client_secrets"));
    const resume = async () => {
      const before = mints().length;
      const response = await call(learner, "POST", path, {});
      expect(response.statusCode, response.body).toBe(200);
      expect(mints()).toHaveLength(before + 1);
      return JSON.parse(mints().at(-1)!.body).session.instructions as string;
    };

    const allowed = await resume();
    expect(allowed).toContain(lessonAnswer);
    expect(allowed).toContain(courseAnswer);
    expect(allowed).not.toContain("Learner: Practice turn 1\n");
    expect(allowed).not.toContain("Stored passage from the field guide");

    await sql`update learning_objects set trashed_at = now() where id = ${lessonId}`;
    const trashed = await resume();
    expect(trashed).not.toContain(lessonAnswer);
    expect(trashed).toContain(WITHHELD_ANSWER);
    expect(trashed).toContain(courseAnswer);

    await sql`update course_enrollments set status = 'revoked' where course_id = ${courseId} and user_id = ${learner.user.id}`;
    const revoked = await resume();
    expect(revoked).not.toContain(lessonAnswer);
    expect(revoked).not.toContain(courseAnswer);
    expect(revoked).toContain("Learner: Practice turn 19");

    const elsewhere = (await signup(ctx.app)).user.tenantId;
    await sql`update mentor_conversations set context_tenant_id = ${elsewhere} where id = ${id}`;
    const before = mints().length;
    const refused = await call(learner, "POST", path, {});
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.json().error).toBe("conversation_elsewhere");
    expect(mints()).toHaveLength(before);
  });

  it("is not for learners their organisation offers no AI", async () => {
    const { owner } = await speakingOrg();
    const student = await addUser(ctx.app, owner, "student");
    expect((await call(student, "POST", "/v1/me/voice/realtime-recognition")).statusCode).toBe(403);
  });

  it("has the sentence in every language of the portal, and has the model translate it elsewhere", () => {
    const none = { name: null, product: "Test Academy" };
    expect([...SPOKEN_NOTICE_LANGUAGES].sort()).toEqual(["de", "en", "es", "et", "fr", "it"]);
    expect(spokenNoticeBlock("de-AT", "German", none)).toContain(
      `exactly this sentence: "${spokenAiNotice("de", none)}"`,
    );
    expect(spokenNoticeBlock("pl", "Polish", none)).toContain(
      `translated into Polish: "${spokenAiNotice("en", none)}"`,
    );
    expect(spokenAiNotice("pl", none)).toBe(spokenAiNotice("en", none));
  });
});
