/**
 * The routes of language courses: a course's language, lesson audio, speaking feedback and a learner's own
 * recordings. One registrar calls the parts below in route order; they share one context built per registration.
 */
import { createHash, randomUUID } from "node:crypto";

import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  QuizContent,
  SetCourseLanguageRequest,
  SpeakingFeedbackRequest,
  type CourseLanguage,
  type QuizQuestion,
  type Role,
  type SpeakingFeedback,
  answerMood,
} from "@academy/contracts";
import { MOOD_FIELD_RULE } from "../../ai/mood.js";
import { can, requirePermission, type Claims } from "../../auth/plugin.js";
import { limit } from "../../auth/ratelimit.js";
import { markedSpeech, recordAudio } from "../../ai/audio.js";
import type { AiGateway } from "../../ai/gateway.js";
import type { AiRouter } from "../../ai/resolver.js";
import { audit } from "../../compliance/audit.js";
import { hasConsent, requireOwnSession, setConsent } from "../../compliance/consents.js";
import { restricts } from "../../policy/person-rights.js";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { providerFailure } from "../../integrations/http.js";
import type { ObjectStore } from "../../storage/store.js";
import { learnerAi } from "../mentor/access.js";
import { studyable } from "../learning/routes.js";
import type { Config } from "../../config.js";
import { languageName } from "./names.js";

export { languageName };

const IdParams = z.object({ id: z.uuid() });
const AudioParams = z.object({ id: z.uuid(), questionId: z.string().min(1).max(64) });
const F_AUDIO = "speaking_recordings.audio";
/** 30 s of 16 kHz mono WAV, as base64. */
const MAX_RECORDING_BASE64 = Math.ceil(((44 + 30 * 32_000) * 4) / 3) + 16;
/** Kept this long, then removed by the hourly sweep. */
export const RECORDINGS_DAYS = 30;

/** Words only, for comparing what was heard with what was meant. */
const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFC")
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);

/** How much of the text was heard back, 0–1 (each word once). */
export function heardShare(text: string, heard: string): number {
  const want = wordsOf(text);
  if (!want.length) return 1;
  const pool = new Map<string, number>();
  for (const w of wordsOf(heard)) pool.set(w, (pool.get(w) ?? 0) + 1);
  let hit = 0;
  for (const w of want) {
    const n = pool.get(w) ?? 0;
    if (n > 0) {
      hit++;
      pool.set(w, n - 1);
    }
  }
  return hit / want.length;
}

const SpeakingFeedbackOutput = z.object({
  fulfilled: z.boolean(),
  feedback: z.string().max(2000),
  better: z.string().max(2000),
  mood: z.string().nullish(),
});

const RecordingRequest = z.object({
  questionId: z.string().min(1).max(64),
  audio: z.string().min(100).max(MAX_RECORDING_BASE64),
  scores: z.record(z.string(), z.unknown()).optional(),
});

interface Deps {
  config: Pick<Config, "contentCredentials">;
  sql: Sql;
  redis: Redis;
  gateway: AiGateway;
  router: AiRouter;
  store: ObjectStore;
  personKeys: PersonKeyring;
}

/**
 * The lesson audio of a spoken question: kept once made, else spoken by the organisation's voice, heard back and
 * stored. Built once per registration.
 */
function lessonAudioOf(app: FastifyInstance, { config, sql, redis, gateway, router, store }: Deps) {
  async function lessonAudio(user: Claims, q: QuizQuestion): Promise<{ body: Readable | Buffer; contentType: string }> {
    const started = Date.now();
    const speaker = await router.speaker(user.tid, "speech.lesson", (served) =>
      recordAudio(sql, {
        tenantId: user.tid,
        userId: user.sub,
        feature: "lesson_audio",
        purpose: "speech.lesson",
        platform: false,
        served,
        latencyMs: Date.now() - started,
      }),
    );
    if (!speaker) throw new HttpError(409, "speech_not_connected", "the organisation has no voice for its lessons");
    // One stored file per provider, model and voice that read it: the first in the chain when all is well, else
    // the one that stepped in.
    const hashOf = (l: { connectionId: string; model: string; voice: string | null }) =>
      createHash("sha256")
        .update([q.say, q.language, l.connectionId, l.model, l.voice ?? ""].join("\u0000"))
        .digest("hex");
    const hashes = speaker.links.map(hashOf);
    const stored = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<{ hash: string; storeKey: string; contentType: string }[]>`
      select hash, store_key, content_type from lesson_audio where hash = any(${hashes})`,
    );
    for (const h of hashes) {
      const kept = stored.find((r) => r.hash === h);
      const body = kept && (await store.get(kept.storeKey));
      if (kept && body) return { body, contentType: kept.contentType };
    }
    await limit(redis, `lesson-audio:${user.sub}`, 60, 60);
    await gateway.admitTenant(user.tid);
    let spoken;
    try {
      spoken = await speaker.speak(q.say!, { language: q.language });
    } catch (err) {
      throw providerFailure(err);
    }
    // Made by the AI: Content Credentials on the file where they are set up (Art. 50 (2) AI Act, ADR 0290).
    // The file names the provider that really read it, which isn't always the first in the chain (ADR 0295).
    const by = spoken.by;
    const hash = hashOf(
      speaker.links.find((l) => l.connectionId === by.connectionId && l.model === by.model) ?? {
        ...by,
        voice: by.voice,
      },
    );
    const audio = await markedSpeech(config, spoken, "lessonAudio");
    const extension = spoken.contentType.includes("wav") ? "wav" : "mp3";
    const key = `lesson-audio/${user.tid}/${hash}.${extension}`;
    await store.put(key, audio);
    // Heard back: does the recognition understand what the voice said?
    let heard: string | null = null;
    const transcriber = await router.transcriber(user.tid, "transcription.dictation", (served) =>
      recordAudio(sql, {
        tenantId: user.tid,
        userId: user.sub,
        feature: "lesson_audio_check",
        purpose: "transcription.dictation",
        platform: false,
        served,
      }),
    );
    if (transcriber) {
      const file = join(tmpdir(), `lesson-audio-${randomUUID()}.${extension}`);
      try {
        await writeFile(file, audio);
        heard = (await transcriber.transcribe(file, q.language!.slice(0, 2)))
          .map((s) => s.text)
          .join(" ")
          .trim();
      } catch (err) {
        app.log.warn({ err }, "lesson audio could not be heard back");
      } finally {
        await rm(file, { force: true });
      }
    }
    const matches = heard === null ? null : heardShare(q.say!, heard) >= 0.8;
    if (matches === false)
      app.log.warn({ questionId: q.id, heard }, "lesson audio: the recognition heard something else");
    await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx`
      insert into lesson_audio (tenant_id, hash, store_key, content_type, heard, matches)
      values (${user.tid}, ${hash}, ${key}, ${spoken.contentType}, ${heard}, ${matches})
      on conflict (tenant_id, hash) do nothing`,
    );
    return { body: audio, contentType: spoken.contentType };
  }

  return lessonAudio;
}

/** The services, route options and question lookups the route parts share, built once per registration. */
function languageContext(app: FastifyInstance, deps: Deps) {
  const { sql } = deps;
  const authed = { preHandler: [app.authenticate] };
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };

  /** The course's language, if it teaches one. */
  async function courseLanguage(tx: Tx, courseId: string): Promise<CourseLanguage | null> {
    const [c] = await tx<
      { targetLanguage: string | null; instructionLanguage: string | null; cefrLevel: CourseLanguage["level"] | null }[]
    >`
      select target_language, instruction_language, cefr_level from courses where id = ${courseId}`;
    return c?.targetLanguage
      ? { target: c.targetLanguage, instruction: c.instructionLanguage ?? "en", level: c.cefrLevel ?? "A1" }
      : null;
  }

  /** A question of a quiz the person may study (or a trainer sees). */
  async function questionOf(user: Claims, loId: string, questionId: string) {
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const ctx = await studyable(tx, user, loId);
      if (ctx.learningObject.type !== "quiz") throw notFound("question");
      const quiz = QuizContent.safeParse(ctx.learningObject.content);
      const question = quiz.success ? quiz.data.questions.find((q) => q.id === questionId) : undefined;
      if (!question) throw notFound("question");
      return { question, courseId: ctx.courseId, language: await courseLanguage(tx, ctx.courseId) };
    });
  }

  /**
   * Whether my own recordings are kept (30 days, mine alone): only with my consent, whatever my age
   * (ADR 0293). Not while I restrict processing.
   */
  async function keeps(user: Claims): Promise<boolean> {
    if (user.kind === "account") return false;
    // Recordings are course work: none kept while the person restricts it (ADR 0297).
    if (await restricts(sql, user.sub, "coursework")) return false;
    return withTenant(sql, { tenantId: user.tid }, (tx) => hasConsent(tx, user.sub, "keep_recordings"));
  }

  return { ...deps, authed, authoring, questionOf, lessonAudio: lessonAudioOf(app, deps), keeps };
}

/** What the route parts share. */
type LanguageContext = ReturnType<typeof languageContext>;

/** A course's language, set by its trainers. */
function registerCourseLanguage(app: FastifyInstance, { sql, authoring }: LanguageContext) {
  /** What a course teaches: its language, the one it explains in, and the level. Null: not a language course. */
  app.patch("/v1/courses/:id/language", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { language } = parseBody(SetCourseLanguageRequest, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        update courses set target_language = ${language?.target ?? null}, instruction_language = ${language?.instruction ?? null},
          cefr_level = ${language?.level ?? null}, updated_at = now()
        where id = ${id} returning id`;
      if (!row) throw notFound("course");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "course.language_set",
        target: `course:${id}`,
        details: { language },
      });
      return { language };
    });
  });
}

/** The route that serves a spoken question's audio. */
function registerQuestionAudio(app: FastifyInstance, { authed, questionOf, lessonAudio }: LanguageContext) {
  /**
   * The audio of a spoken question (listen, dictation, repeat): what it says, in its language, made
   * once with the lesson's voice and kept. When it is made, the speech recognition hears it back; a
   * text it can't recognise is noted for the trainers (it still plays).
   */
  app.get("/v1/learning-objects/:id/questions/:questionId/audio", authed, async (req, reply) => {
    const { id, questionId } = AudioParams.parse(req.params);
    const user = req.user;
    const { question } = await questionOf(user, id, questionId);
    if (!question.say || !question.language) throw notFound("audio");
    const audio = await lessonAudio(user, question);
    reply.header("content-type", audio.contentType).header("cache-control", "private, max-age=86400");
    return reply.send(audio.body);
  });
}

/** Feedback on a spoken answer. */
function registerSpeakingFeedback(app: FastifyInstance, { sql, gateway, authed, questionOf }: LanguageContext) {
  /**
   * Feedback on a spoken answer to a speaking task (ADR 0204): whether it does what was asked, what
   * to improve, and the answer said better at the learner's level. Practice, never a grade.
   */
  app.post("/v1/learning-objects/:id/speaking-feedback", authed, async (req): Promise<SpeakingFeedback> => {
    const { id } = IdParams.parse(req.params);
    const { questionId, said } = parseBody(SpeakingFeedbackRequest, req.body);
    const user = req.user;
    const { question, language } = await questionOf(user, id, questionId);
    if (question.type !== "speak")
      throw new HttpError(400, "not_speaking_task", "this question is not a speaking task");
    const target = question.language ?? language?.target ?? "en";
    const explain = language?.instruction ?? "en";
    // AI for learners as with practice questions (ADR 0272): the organisation's switch for its own
    // learners, the platform's models for the platform's own (whose account, whose AI, ADR 0109).
    const ai = await learnerAi(sql, user);
    if (!ai.allowed) throw new HttpError(403, "ai_not_enabled", "your organisation hasn't turned on AI for learners");
    const provider = ai.platform
      ? await gateway.platformProvider("chat.practice")
      : await gateway.providerFor(user.tid, "chat.practice");
    // Feedback on the person's language: the organisation's switch "language feedback" (ADR 0291).
    await gateway.admit(user.tid, user.sub, "feedback");
    const started = Date.now();
    try {
      const result = await provider.generateJson({
        feature: "speaking_feedback",
        system: [
          `You are a friendly ${languageName(target)} teacher. A learner${language ? ` at CEFR level ${language.level}` : ""} answered a speaking task aloud; you see what the speech recognition heard.`,
          `fulfilled: whether the answer does what the task asks. feedback: two or three short sentences in ${languageName(explain)} on content, vocabulary and grammar, encouraging and concrete. better: the learner's answer said correctly and naturally in ${languageName(target)}, at their level, close to what they meant.`,
          "Judge the language only. Never comment on the learner's voice, accent as a person, mood or confidence.",
          MOOD_FIELD_RULE,
        ].join("\n\n"),
        prompt: `Task: ${question.prompt}\n\nWhat the learner said: ${said}`,
        sources: [],
        schema: SpeakingFeedbackOutput,
      });
      await gateway.record({
        tenantId: user.tid,
        userId: user.sub,
        feature: "speaking_feedback",
        provider: ai.platform ? `platform:${provider.name}` : provider.name,
        model: result.model,
        usage: result.usage,
        latencyMs: Date.now() - started,
        stopReason: result.stopReason,
        servedBy: result.servedBy,
      });
      const { mood, ...feedback } = result.value;
      return { ...feedback, mood: answerMood(mood) };
    } catch (err) {
      throw providerFailure(err);
    }
  });
}

/** A learner's own recordings: keep one, list them, play one. */
function registerRecordings(app: FastifyInstance, { sql, personKeys, authed, questionOf, keeps }: LanguageContext) {
  /** Keeps a recording of mine (sealed with my key) when I chose to keep them; else nothing is stored. */
  app.post(
    "/v1/learning-objects/:id/recordings",
    { ...authed, bodyLimit: MAX_RECORDING_BASE64 + 64 * 1024 },
    async (req, reply) => {
      const { id } = IdParams.parse(req.params);
      const body = parseBody(RecordingRequest, req.body);
      const user = req.user;
      await questionOf(user, id, body.questionId);
      if (!(await keeps(user))) return reply.status(204).send();
      const recordingId = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
        const [row] = await tx<{ id: string }[]>`
        insert into speaking_recordings (tenant_id, user_id, learning_object_id, question_id, audio, scores)
        values (${user.tid}, ${user.sub}, ${id}, ${body.questionId}, ${await personKeys.encrypt(tx, user.sub, F_AUDIO, body.audio)}, ${body.scores ? tx.json(body.scores as never) : null})
        returning id`;
        // At most the last ten per question.
        await tx`
        delete from speaking_recordings where user_id = ${user.sub} and learning_object_id = ${id} and question_id = ${body.questionId}
          and id not in (select id from speaking_recordings where user_id = ${user.sub} and learning_object_id = ${id} and question_id = ${body.questionId} order by created_at desc limit 10)`;
        return row!.id;
      });
      return reply.status(201).send({ id: recordingId });
    },
  );

  /** My recordings of a question, newest first (only mine; teachers never see them). */
  app.get("/v1/learning-objects/:id/recordings", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { question } = z.object({ question: z.string().min(1).max(64) }).parse(req.query);
    const user = req.user;
    const rows = await withTenant(
      sql,
      { tenantId: user.tid, userId: user.sub },
      (tx) => tx<{ id: string; scores: unknown; createdAt: Date }[]>`
      select id, scores, created_at from speaking_recordings
      where user_id = ${user.sub} and learning_object_id = ${id} and question_id = ${question}
      order by created_at desc limit 10`,
    );
    return {
      recordings: rows.map((r) => ({ id: r.id, scores: r.scores ?? null, createdAt: r.createdAt.toISOString() })),
    };
  });

  app.get("/v1/me/recordings/:id/audio", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const audio = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const [r] = await tx<
        { audio: string }[]
      >`select audio from speaking_recordings where id = ${id} and user_id = ${user.sub}`;
      return r ? personKeys.decrypt(tx, { tenantId: user.tid, userId: user.sub, field: F_AUDIO }, r.audio) : null;
    });
    if (!audio) throw notFound("recording");
    return reply
      .header("content-type", "audio/wav")
      .header("cache-control", "private, no-store")
      .send(Buffer.from(audio, "base64"));
  });
}

/** Whether a learner's recordings are kept: their consent, given or withdrawn, and read back. */
function registerRecordingSettings(app: FastifyInstance, { sql, store, authed, keeps }: LanguageContext) {
  /**
   * My consent to keep my recordings (ADR 0293), given to the text's current version; withdrawn,
   * the ones kept go at once. Only I give it, in my own session.
   */
  app.put("/v1/me/recordings/settings", authed, async (req) => {
    const { keep, version, locale } = parseBody(
      z.object({ keep: z.boolean(), version: z.string().max(40).optional(), locale: z.string().max(10).optional() }),
      req.body,
    );
    const user = req.user;
    if (user.kind === "account")
      throw new HttpError(409, "no_membership", "recordings belong to the courses of an organisation");
    if (keep) requireOwnSession(user);
    const [m] = await sql<
      { roles: Role[] }[]
    >`select roles from users where id = ${user.sub} and tenant_id = ${user.tid}`;
    if (!m) throw notFound("user");
    await setConsent(
      { sql, store },
      { tenantId: user.tid, userId: user.sub, roles: m.roles },
      "keep_recordings",
      keep,
      { version, locale, via: "account" },
    );
    return { keep };
  });

  app.get("/v1/me/recordings/settings", authed, async (req) => ({
    keep: await keeps(req.user),
    days: RECORDINGS_DAYS,
    staff: can(req.user, "teach"),
  }));
}

/**
 * Language courses (ADR 0204): a course names the language it teaches; spoken questions get their
 * audio (made once, heard back to check it, then kept); a speaking task gets feedback; a learner's
 * own recordings stay theirs for 30 days. Lesson audio runs on the course's organisation's AI: the
 * resources follow the course.
 */
export async function languageRoutes(app: FastifyInstance, deps: Deps) {
  const ctx = languageContext(app, deps);
  registerCourseLanguage(app, ctx);
  registerQuestionAudio(app, ctx);
  registerSpeakingFeedback(app, ctx);
  registerRecordings(app, ctx);
  registerRecordingSettings(app, ctx);
}

/** The hourly sweep: recordings older than 30 days go (ADR 0204). */
export async function purgeRecordings(sql: Sql): Promise<number> {
  const gone =
    await sql`delete from speaking_recordings where created_at < now() - make_interval(days => ${RECORDINGS_DAYS})`;
  return gone.count;
}
