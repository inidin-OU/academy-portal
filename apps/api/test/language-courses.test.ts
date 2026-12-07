import { CONSENT_TEXTS } from "@academy/contracts";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, MentorStreamEvent } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { languagePlanContext } from "../src/kits/language.js";
import { heardShare, purgeRecordings } from "../src/modules/language/routes.js";
import { addUser, bearer, createTestApp, signup, uniqueSlug, type TestContext } from "./helpers.js";

let lessonType = "audio/mpeg";
const seen: { path: string; body: string }[] = [];

/** An OpenAI-compatible stand-in: chat (JSON answers by what is asked, and a streamed partner), speech output and recognition. */
function fake(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = req.url ?? "";
      const raw = Buffer.concat(chunks).toString("utf8");
      seen.push({ path, body: raw });
      const json = (v: unknown) => (
        res.writeHead(200, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      if (path.endsWith("/models"))
        return json({ data: [{ id: "fake-chat" }, { id: "fake-whisper" }, { id: "fake-tts" }] });
      if (path.endsWith("/audio/voices"))
        return json({
          items: [
            { id: "v-1", name: "Heidi", languages: ["de"] },
            { id: "v-es", name: "Lucía", languages: ["es"] },
          ],
        });
      if (path.endsWith("/audio/speech"))
        return (
          res.writeHead(200, { "content-type": lessonType }),
          res.end(Buffer.from(lessonType === "audio/wav" ? "RIFF0000WAVE" : "ID3 lesson audio"))
        );
      if (path.endsWith("/audio/transcriptions"))
        return json({ duration: 2, segments: [{ start: 0, end: 2, text: " ¿Dónde está la estación?" }] });
      const body = JSON.parse(raw || "{}") as { stream?: boolean; messages?: { content: unknown }[] };
      const all = JSON.stringify(body.messages ?? []);
      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        // Spoken, the partner answers in Spanish and explains in German.
        const said = all.includes("hears your answer read aloud")
          ? "¡Hola! ¿Qué desea tomar usted hoy en el café? Das heißt: Was möchten Sie heute im Café trinken?"
          : "¡Hola! ¿Qué desea?";
        res.write(`data: ${JSON.stringify({ model: "fake-chat", choices: [{ delta: { content: said } }] })}\n\n`);
        res.write(
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 3 } })}\n\n`,
        );
        return res.end("data: [DONE]\n\n");
      }
      let content: unknown = { memories: [] };
      if (all.includes("speaking task"))
        content = { fulfilled: true, feedback: "Gut gemacht.", better: "Vivo en Madrid y trabajo en una oficina." };
      if (all.includes("practice conversation"))
        content = {
          good: ["Höflich gefragt"],
          practise: [{ said: "Yo quiero café", better: "Quisiera un café", why: "höflicher" }],
          words: [{ word: "la cuenta", meaning: "die Rechnung" }],
        };
      json({
        model: "fake-chat",
        choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }],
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
  ctx = await createTestApp({ ai: { ...loadConfig().ai, fallback: null } });
}, 60_000);
afterAll(async () => {
  await ctx.close();
  server.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST" | "PATCH", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });

const QUESTIONS = [
  {
    id: "q1",
    prompt: "¿Cómo se dice 'Bahnhof'?",
    options: [
      { id: "a", text: "la estación" },
      { id: "b", text: "el banco" },
    ],
    correctOptionIds: ["a"],
  },
  {
    id: "q2",
    type: "listen",
    language: "es",
    say: "La estación está a la derecha.",
    prompt: "Wo ist der Bahnhof?",
    options: [
      { id: "a", text: "rechts" },
      { id: "b", text: "links" },
    ],
    correctOptionIds: ["a"],
  },
  {
    id: "q3",
    type: "dictation",
    language: "es",
    say: "¿Dónde está la estación?",
    prompt: "Schreiben Sie, was Sie hören.",
    options: [],
    correctOptionIds: [],
  },
  {
    id: "q4",
    type: "repeat",
    language: "es",
    say: "Buenos días",
    prompt: "Sprechen Sie nach.",
    options: [],
    correctOptionIds: [],
  },
  {
    id: "q5",
    type: "speak",
    language: "es",
    prompt: "Erzählen Sie, wo Sie wohnen und arbeiten.",
    options: [],
    correctOptionIds: [],
  },
  {
    id: "q6",
    type: "roleplay",
    language: "es",
    prompt: "Bestellen Sie im Café.",
    options: [],
    correctOptionIds: [],
    roleplay: {
      scenario: "Ein Café in Madrid.",
      aiRole: "der Kellner",
      goal: "einen Kaffee bestellen und zahlen",
      phrases: ["Quisiera…", "La cuenta, por favor."],
    },
  },
];

/** An organisation with a Spanish course whose quiz has every kind of spoken question, and a student in it. */
async function spanishCourse() {
  const owner = await signup(ctx.app);
  const made = await call(owner, "POST", "/v1/admin/ai/connections", {
    vendor: "compatible",
    endpoint: url(),
    voice: "v-1",
    models: { standard: "fake-chat", transcription: "fake-whisper", speech: "fake-tts" },
  });
  expect(made.statusCode, made.body).toBe(201);
  const course = (await call(owner, "POST", "/v1/courses", { title: "Spanisch A1", summary: "Für unterwegs." })).json()
    .course as { id: string };
  const mod = (await call(owner, "POST", `/v1/courses/${course.id}/modules`, { title: "Unterwegs" })).json().module as {
    id: string;
  };
  const quiz = await call(owner, "POST", `/v1/modules/${mod.id}/learning-objects`, {
    type: "quiz",
    title: "Am Bahnhof",
    content: { questions: QUESTIONS, passThreshold: 0.7 },
  });
  expect(quiz.statusCode, quiz.body).toBe(201);
  const lo = quiz.json().learningObject as { id: string };
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  const student = await addUser(ctx.app, owner, "student");
  return { owner, student, course, lo };
}

describe("language courses (ADR 0204)", () => {
  it("names the language a course teaches, keeps spoken answers out of public content and practice out of the score", async () => {
    const { owner, student, course, lo } = await spanishCourse();
    const set = await call(owner, "PATCH", `/v1/courses/${course.id}/language`, {
      language: { target: "es", instruction: "de", level: "A1" },
    });
    expect(set.statusCode, set.body).toBe(200);
    expect((await call(owner, "GET", `/v1/courses/${course.id}`)).json().course.language).toEqual({
      target: "es",
      instruction: "de",
      level: "A1",
    });
    expect((await call(student, "PATCH", `/v1/courses/${course.id}/language`, { language: null })).statusCode).toBe(
      403,
    );

    const seenByStudent = (await call(student, "GET", `/v1/courses/${course.id}`)).json().course.modules[0]
      .learningObjects[0].content.questions as Record<string, unknown>[];
    const byId = Object.fromEntries(seenByStudent.map((q) => [q.id, q]));
    expect(byId.q2).toMatchObject({ type: "listen", language: "es", audio: true });
    expect(byId.q2!.say).toBeUndefined();
    expect(byId.q3).toMatchObject({ type: "dictation", audio: true, options: [] });
    expect(byId.q3!.say).toBeUndefined();
    expect(byId.q4).toMatchObject({ type: "repeat", say: "Buenos días", audio: true });
    expect(byId.q6).toMatchObject({ type: "roleplay", roleplay: { aiRole: "der Kellner" } });

    // Dictation ignores case and punctuation; repeat, speak and role play are practice, outside the score.
    const attempt = await call(student, "POST", `/v1/learning-objects/${lo.id}/attempts`, {
      answers: { q1: ["a"], q2: ["a"], q3: ["dónde está la estación"] },
    });
    expect(attempt.statusCode, attempt.body).toBe(201);
    expect(attempt.json()).toMatchObject({ score: 1, passed: true });
    const wrong = await call(student, "POST", `/v1/learning-objects/${lo.id}/attempts`, {
      answers: { q1: ["a"], q2: ["b"], q3: ["donde esta"] },
    });
    expect(wrong.json().score).toBeCloseTo(1 / 3, 5);
  });

  it("makes a question's audio once in its language, hears it back, and keeps it", async () => {
    const { student, lo } = await spanishCourse();
    seen.length = 0;
    const first = await call(student, "GET", `/v1/learning-objects/${lo.id}/questions/q3/audio`);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.rawPayload.toString()).toBe("ID3 lesson audio");
    const spoken = seen.filter((s) => s.path.endsWith("/audio/speech"));
    expect(spoken).toHaveLength(1);
    // The Spanish voice reads the Spanish sentence, not the provider's German one.
    expect(JSON.parse(spoken[0]!.body)).toMatchObject({ input: "¿Dónde está la estación?", voice: "v-es" });
    expect(seen.some((s) => s.path.endsWith("/audio/transcriptions"))).toBe(true);
    const [kept] = await ctx.services.sql<
      { heard: string; matches: boolean }[]
    >`select heard, matches from lesson_audio where tenant_id = ${student.user.tenantId}`;
    expect(kept).toMatchObject({ heard: "¿Dónde está la estación?", matches: true });

    const again = await call(student, "GET", `/v1/learning-objects/${lo.id}/questions/q3/audio`);
    expect(again.rawPayload.toString()).toBe("ID3 lesson audio");
    expect(seen.filter((s) => s.path.endsWith("/audio/speech"))).toHaveLength(1);
    // Questions without anything to hear have no audio.
    expect((await call(student, "GET", `/v1/learning-objects/${lo.id}/questions/q5/audio`)).statusCode).toBe(404);
  });

  it("keeps a WAV voice in the same format for storage and recognition", async () => {
    const { student, lo } = await spanishCourse();
    seen.length = 0;
    lessonType = "audio/wav";
    try {
      const result = await call(student, "GET", `/v1/learning-objects/${lo.id}/questions/q3/audio`);
      expect(result.statusCode).toBe(200);
      expect(result.headers["content-type"]).toContain("audio/wav");
      const transcription = seen.find((entry) => entry.path.endsWith("/audio/transcriptions"));
      expect(transcription?.body).toMatch(/filename="lesson-audio-[a-f0-9-]+\.wav"/);
      expect(transcription?.body).toContain("Content-Type: audio/wav");
      const [stored] = await ctx.services
        .sql`select store_key, matches from lesson_audio where tenant_id = ${student.user.tenantId}`;
      expect(stored).toMatchObject({ storeKey: expect.stringMatching(/\.wav$/), matches: true });
    } finally {
      lessonType = "audio/mpeg";
    }
  });

  it("gives feedback on a speaking task and keeps the learner's own recordings for them alone", async () => {
    const { owner, student, lo } = await spanishCourse();
    // The feedback comes from an AI: only once the organisation turns on AI for learners (ADR 0272).
    const off = await call(student, "POST", `/v1/learning-objects/${lo.id}/speaking-feedback`, {
      questionId: "q5",
      said: "Yo vivo Madrid",
    });
    expect(off.statusCode).toBe(403);
    expect(off.json().error).toBe("ai_not_enabled");
    expect((await call(owner, "PUT", "/v1/admin/ai-for-learners", { enabled: true })).statusCode).toBe(200);
    const feedback = await call(student, "POST", `/v1/learning-objects/${lo.id}/speaking-feedback`, {
      questionId: "q5",
      said: "Yo vivo Madrid y trabajo oficina",
    });
    expect(feedback.statusCode, feedback.body).toBe(200);
    // With the mascot's face, checked against the list (ADR 0368): the stand-in model gives none, so smile.
    expect(feedback.json()).toEqual({
      fulfilled: true,
      feedback: "Gut gemacht.",
      better: "Vivo en Madrid y trabajo en una oficina.",
      mood: "smile",
    });
    // The organisation switches language feedback off on its own (ADR 0291): refused while off, back on it answers.
    expect(
      (await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { language_feedback: false } })).statusCode,
    ).toBe(200);
    const switchedOff = await call(student, "POST", `/v1/learning-objects/${lo.id}/speaking-feedback`, {
      questionId: "q5",
      said: "Yo vivo Madrid",
    });
    expect(switchedOff.statusCode).toBe(403);
    expect(switchedOff.json().error).toBe("ai_function_off");
    await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { language_feedback: true } });
    expect(
      (
        await call(student, "POST", `/v1/learning-objects/${lo.id}/speaking-feedback`, {
          questionId: "q5",
          said: "Yo vivo Madrid",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await call(student, "POST", `/v1/learning-objects/${lo.id}/speaking-feedback`, { questionId: "q1", said: "x" })
      ).json().error,
    ).toBe("not_speaking_task");

    const audio = Buffer.concat([Buffer.from("RIFF....WAVEfmt "), Buffer.alloc(3000, 2)]).toString("base64");
    // Kept only with the learner's consent, to the text's current version (ADR 0293).
    expect((await call(student, "GET", "/v1/me/recordings/settings")).json()).toMatchObject({ keep: false, days: 30 });
    expect(
      (await call(student, "POST", `/v1/learning-objects/${lo.id}/recordings`, { questionId: "q4", audio })).statusCode,
    ).toBe(204);
    expect((await call(student, "PUT", "/v1/me/recordings/settings", { keep: true })).json().error).toBe(
      "consent_text_changed",
    );
    expect(
      (
        await call(student, "PUT", "/v1/me/recordings/settings", {
          keep: true,
          version: CONSENT_TEXTS.keep_recordings.version,
        })
      ).json(),
    ).toEqual({ keep: true });
    expect((await call(student, "GET", "/v1/me/recordings/settings")).json()).toMatchObject({ keep: true, days: 30 });
    const kept = await call(student, "POST", `/v1/learning-objects/${lo.id}/recordings`, {
      questionId: "q4",
      audio,
      scores: { overall: 80 },
    });
    expect(kept.statusCode, kept.body).toBe(201);
    const list = (await call(student, "GET", `/v1/learning-objects/${lo.id}/recordings?question=q4`)).json()
      .recordings as { id: string; scores: unknown }[];
    expect(list).toEqual([expect.objectContaining({ scores: { overall: 80 } })]);
    const played = await call(student, "GET", `/v1/me/recordings/${list[0]!.id}/audio`);
    expect(played.rawPayload.toString("base64")).toBe(audio);
    // Sealed at rest, and nobody else sees it, not even the organisation's owner.
    const [row] = await ctx.services.sql<
      { audio: string }[]
    >`select audio from speaking_recordings where id = ${list[0]!.id}`;
    expect(row!.audio.startsWith("penc:")).toBe(true);
    expect((await call(owner, "GET", `/v1/me/recordings/${list[0]!.id}/audio`)).statusCode).toBe(404);

    // Old ones go after 30 days; switching keeping off removes the rest and keeps nothing more.
    await ctx.services
      .sql`update speaking_recordings set created_at = now() - interval '31 days' where id = ${list[0]!.id}`;
    expect(await purgeRecordings(ctx.services.sql)).toBeGreaterThanOrEqual(1);
    await call(student, "POST", `/v1/learning-objects/${lo.id}/recordings`, { questionId: "q4", audio });
    expect((await call(student, "PUT", "/v1/me/recordings/settings", { keep: false })).json()).toEqual({ keep: false });
    expect(
      (await call(student, "GET", `/v1/learning-objects/${lo.id}/recordings?question=q4`)).json().recordings,
    ).toEqual([]);
    expect(
      (await call(student, "POST", `/v1/learning-objects/${lo.id}/recordings`, { questionId: "q4", audio })).statusCode,
    ).toBe(204);
  });

  it("is a conversation partner in the language, with feedback afterwards", async () => {
    const { owner, course } = await spanishCourse();
    const conversation = (await call(owner, "POST", "/v1/mentor/conversations", { courseId: course.id })).json()
      .conversation as {
      id: string;
    };
    const roleplay = QUESTIONS[5]!.roleplay!;
    const res = await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/messages`, {
      text: "Hola, quisiera un café",
      partner: { language: "es", level: "A1", strictness: "gentle", roleplay },
    });
    expect(res.statusCode).toBe(200);
    const events = res.body
      .split("\n\n")
      .filter((l) => l.startsWith("data: "))
      .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent);
    expect(events.some((e) => e.type === "done")).toBe(true);
    const asked = seen
      .filter((s) => s.path.endsWith("/chat/completions") && s.body.includes('"stream":true'))
      .at(-1)!.body;
    expect(asked).toContain("conversation partner for practising Spanish at CEFR level A1");
    expect(asked).toContain("You are der Kellner");
    await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { language_feedback: false } });
    expect(
      (
        await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/partner-feedback`, {
          language: "es",
          level: "A1",
        })
      ).json().error,
    ).toBe("ai_function_off");
    await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { language_feedback: true } });
    const feedback = await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/partner-feedback`, {
      language: "es",
      level: "A1",
    });
    expect(feedback.statusCode, feedback.body).toBe(200);
    expect(feedback.json()).toMatchObject({
      practise: [{ better: "Quisiera un café" }],
      words: [{ word: "la cuenta" }],
    });
    const count = () => seen.filter((s) => s.path.endsWith("/chat/completions")).length;
    const before = count();
    const assess = (language: string) =>
      call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/partner-feedback`, { language });
    expect((await assess("fr")).json().error).toBe("practice_history_unavailable");
    const other = await signup(ctx.app);
    await ctx.services
      .sql`update mentor_conversations set context_tenant_id = ${other.user.tenantId} where id = ${conversation.id}`;
    expect((await assess("es")).json().error).toBe("practice_history_unavailable");
    await ctx.services
      .sql`update mentor_conversations set context_tenant_id = ${owner.user.tenantId} where id = ${conversation.id}`;
    await ctx.services.sql`update courses set status = 'archived' where id = ${course.id}`;
    expect((await assess("es")).json().error).toBe("practice_history_unavailable");
    await ctx.services.sql`update courses set status = 'published' where id = ${course.id}`;
    // Even an otherwise valid practice history cannot be repurposed as protected knowledge.
    await ctx.services
      .sql`update mentor_conversations set scope = 'knowledge', course_id = null where id = ${conversation.id}`;
    expect((await assess("es")).json().error).toBe("practice_history_unavailable");
    await ctx.services
      .sql`update mentor_conversations set scope = 'courses', course_id = ${course.id} where id = ${conversation.id}`;
    // Representative old ad-hoc exchanges carry no authenticated evidence of their language or mode.
    await ctx.services
      .sql`update mentor_messages set sealed_refs = null where conversation_id = ${conversation.id} and role = 'user'`;
    expect((await assess("es")).json().error).toBe("practice_history_unavailable");
    expect(count()).toBe(before);
  });

  it("speaks each of the partner's sentences with a voice of its language (ADR 0212)", async () => {
    const { owner } = await spanishCourse();
    const conversation = (await call(owner, "POST", "/v1/mentor/conversations", {})).json().conversation as {
      id: string;
    };
    // The person's portal language is German, and their own voice the German one.
    await ctx.services.sql`update users set locale = 'de' where id = ${owner.user.id}`;
    await call(owner, "PUT", "/v1/me/voice", { voice: "v-1" });
    const before = seen.length;
    const res = await call(owner, "POST", `/v1/mentor/conversations/${conversation.id}/messages`, {
      text: "Hola",
      voice: true,
      partner: { language: "es", level: "A1", strictness: "gentle" },
    });
    expect(res.statusCode).toBe(200);
    const events = res.body
      .split("\n\n")
      .filter((l) => l.startsWith("data: "))
      .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent);
    const spoken = seen
      .slice(before)
      .filter((s) => s.path.endsWith("/audio/speech"))
      .map((s) => JSON.parse(s.body) as { input: string; voice: string });
    expect(spoken).toEqual([
      expect.objectContaining({ input: "¡Hola! ¿Qué desea tomar usted hoy en el café?", voice: "v-es" }),
      expect.objectContaining({ input: "Das heißt: Was möchten Sie heute im Café trinken?", voice: "v-1" }),
    ]);
    // Each sentence's text shows as it starts to sound: how far into the answer it reaches.
    const audio = events.filter((e): e is Extract<MentorStreamEvent, { type: "audio" }> => e.type === "audio");
    const answer = (events.find((e) => e.type === "done") as Extract<MentorStreamEvent, { type: "done" }>).message.text;
    expect(audio.map((a) => answer.slice(0, a.upTo).trim())).toEqual([
      "¡Hola! ¿Qué desea tomar usted hoy en el café?",
      answer,
    ]);
  });

  it("gives 60 minutes of their own for each language course a person owns", async () => {
    const { owner, course } = await spanishCourse();
    await call(owner, "PUT", "/v1/admin/voice-minutes", { perPerson: 5 });
    expect((await call(owner, "GET", "/v1/me/dictation")).json().minutes).toMatchObject({ limit: 5 });
    await ctx.services
      .sql`update courses set owner_user_id = ${owner.user.id}, target_language = 'es' where id = ${course.id}`;
    expect((await call(owner, "GET", "/v1/me/dictation")).json().minutes).toMatchObject({ limit: 65 });
  });

  it("plans and writes topic kits that teach a language", async () => {
    const org = await signup(ctx.app);
    const made = await call(org, "POST", "/v1/admin/kits", {
      key: uniqueSlug("spanish"),
      title: "Spanisch für den Beruf",
      language: "de",
      targetLanguage: "es",
      cefr: "A2",
    });
    expect(made.statusCode, made.body).toBe(201);
    const id = made.json().topic?.id ?? made.json().id;
    const topics = (await call(org, "GET", "/v1/admin/kits")).json().topics as {
      id: string;
      targetLanguage: string | null;
      cefr: string | null;
    }[];
    expect(topics.find((t) => t.id === id)).toMatchObject({ targetLanguage: "es", cefr: "A2" });
    expect(languagePlanContext({ targetLanguage: "es", cefr: "A2" })).toContain("Spanish up to CEFR level A2");
    expect(languagePlanContext({ targetLanguage: null, cefr: null })).toBe("");
    expect(heardShare("¿Dónde está la estación?", "donde esta la estación")).toBe(0.5);
  });
});
