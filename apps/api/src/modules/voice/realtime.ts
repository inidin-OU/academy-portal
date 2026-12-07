/** Speaking with the AI beyond dictation: real-time recognition sessions and pronunciation feedback. */
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import {
  AssessPronunciationQuery,
  DictationQuery,
  VoiceUsageRequest,
  type PronunciationResult,
  type RealtimeSessionView,
} from "@academy/contracts";
import { admitPlatformAi } from "../../auth/premium.js";
import type { Claims } from "../../auth/plugin.js";
import { limit } from "../../auth/ratelimit.js";
import { recordAudio } from "../../ai/audio.js";
import type { AiGateway } from "../../ai/gateway.js";
import { mintRealtimeTranscription } from "../../ai/realtime.js";
import { openRelaySession, relayAvailable, relayUnavailable } from "../../relay/sessions.js";
import { RELAY_SAMPLE_RATE } from "@academy/relay-protocol";
import type { AiRouter } from "../../ai/resolver.js";
import { requireAiForUser } from "../../policy/learner.js";
import { requireLiveApproval } from "../../policy/live-providers.js";
import type { Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { providerFailure } from "../../integrations/http.js";
import { listenerOf } from "./listener.js";
import { admitVoice, liveVoiceMinutes } from "./minutes.js";

/** Mistral's real-time recognition model, when the provider's recognition model is a batch one. */
const MISTRAL_REALTIME = "voxtral-mini-transcribe-realtime-3";
/** 30 s of 16 kHz mono WAV: what pronunciation assessment takes at most. */
const MAX_ASSESS_BYTES = 44 + 30 * 32_000;

interface Deps {
  sql: Sql;
  redis: Redis;
  gateway: AiGateway;
  router: AiRouter;
  /** The cell's region: a relay node there is preferred (ADR 0334). */
  region?: string | null;
}

/** Words to compare: lower case, letters and digits only. */
const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFC")
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);

/**
 * Without a pronunciation assessment: whether each word was recognised (ADR 0202). No scores per
 * sound, only "heard" or "missed".
 */
export function heardAgainst(reference: string, heard: string): PronunciationResult {
  const said = wordsOf(heard);
  const pool = new Map<string, number>();
  for (const w of said) pool.set(w, (pool.get(w) ?? 0) + 1);
  const words = reference
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => {
      const w = wordsOf(raw)[0] ?? "";
      const left = pool.get(w) ?? 0;
      if (w && left > 0) pool.set(w, left - 1);
      return {
        word: raw,
        accuracy: null,
        error: (w && left > 0 ? "none" : "omission") as "none" | "omission",
        sounds: [],
      };
    });
  const hit = words.filter((w) => w.error === "none").length;
  const completeness = words.length ? Math.round((hit / words.length) * 100) : 0;
  return {
    heard,
    understood: words.length > 0 && hit / words.length >= 0.8,
    scores: { overall: null, accuracy: null, fluency: null, completeness, prosody: null },
    words,
    detail: "heard",
  };
}

/**
 * Speaking with the AI beyond dictation (ADR 0202): a real-time recognition session for the
 * conversation mode, what a real-time session used, and pronunciation of a sentence.
 */
export async function voiceRealtimeRoutes(app: FastifyInstance, deps: Deps) {
  const { sql, redis, gateway } = deps;
  app.addContentTypeParser(
    ["audio/wav", "audio/x-wav"],
    { parseAs: "buffer", bodyLimit: MAX_ASSESS_BYTES + 1024 },
    (_req, body, done) => done(null, body),
  );
  const signedIn = { preHandler: [app.authenticateAccount] };

  /** One AI request: the person's rate, the organisation's budget, the platform's daily limit. */
  async function admit(user: Claims, platform: boolean) {
    await limit(redis, `voice:${user.sub}`, 30, 60);
    if (user.kind === "account") await admitPlatformAi(sql, redis, user.sub, "learning");
    else {
      await gateway.admit(user.tid, user.sub, "learning");
      if (platform && user.acc) await admitPlatformAi(sql, redis, user.acc);
    }
  }

  const ctx: VoiceCtx = { deps, signedIn, admit };
  registerRealtimeSession(app, ctx);
  registerPronunciation(app, ctx);
}

/** What the voice routes share: the dependencies, the signed-in guard and the admission, built once. */
interface VoiceCtx {
  deps: Deps;
  signedIn: { preHandler: FastifyInstance["authenticateAccount"][] };
  admit: (user: Claims, platform: boolean) => Promise<void>;
}

const scopeOf = (user: Claims, platform: boolean) => (platform ? null : user.tid);

/** The conversation mode's real-time recognition session, and what such a session used. */
function registerRealtimeSession(app: FastifyInstance, ctx: VoiceCtx) {
  const { deps, signedIn, admit } = ctx;
  const { sql, redis, router, region = null } = deps;
  /** A real-time recognition session (Mistral) for the conversation mode: text appears while the person speaks. */
  app.post("/v1/me/voice/realtime-recognition", signedIn, async (req): Promise<RealtimeSessionView> => {
    const query = DictationQuery.safeParse(req.query);
    if (!query.success) throw new HttpError(400, "validation_failed", "language: a language code like de or en-GB");
    const user = req.user;
    const who = await listenerOf(sql, user, req.headers["accept-language"]);
    if (!who.allowed) throw new HttpError(403, "ai_not_enabled", "your organisation hasn't turned on the AI for you");
    const link = (await router.audioLinks(scopeOf(user, who.platform), "transcription.realtime")).find(
      (l) => l.vendor === "mistral",
    );
    if (!link) throw new HttpError(409, "realtime_not_connected", "no real-time recognition is set up for you");
    // Only once whose provider it is approved it for live use (ADR 0311); the browser then talks to our relay, never to Mistral (ADR 0334).
    await requireLiveApproval(sql, user, scopeOf(user, who.platform), "mistral", "live_transcription");
    if (!(await relayAvailable(sql))) throw relayUnavailable();
    // Today's minutes, with what the person's other relayed sessions still hold (ADR 0358).
    const minutes = await liveVoiceMinutes(sql, redis, user, who.platform);
    admitVoice(minutes);
    await admit(user, who.platform);
    // At most what is left of today's minutes, at most a quarter of an hour.
    const seconds = minutes.limit === null ? 900 : Math.min(900, Math.max(30, (minutes.limit - minutes.used) * 60));
    const language = (query.data.language ?? who.language).slice(0, 2);
    let secret: Awaited<ReturnType<typeof mintRealtimeTranscription>>;
    try {
      secret = await mintRealtimeTranscription(
        { ...link, model: /realtime/.test(link.model) ? link.model : MISTRAL_REALTIME },
        seconds,
      );
    } catch (err) {
      throw providerFailure(err);
    }
    // The session's secret goes sealed to a relay node; the browser gets the node and a ticket (ADR 0334).
    // Its minutes and cost are booked from the node's own seconds once it ended (ADR 0358).
    const { sessionId: _relayed, ...relay } = await openRelaySession(sql, {
      user,
      provider: "mistral",
      credential: { url: secret.url, secret: secret.value, language },
      maxSeconds: seconds,
      region,
      charge: { kind: "realtime", platform: who.platform, model: secret.model, minutes },
    });
    return {
      ...relay,
      expiresAt: secret.expiresAt,
      sampleRate: RELAY_SAMPLE_RATE.mistral,
      model: secret.model,
      language,
    };
  });

  /**
   * What a real-time session used, as the browser reports it when it ends. Every real-time session is
   * relayed (ADR 0334) and booked from the node's own seconds (ADR 0358), so the report counts nothing
   * any more; the route stays for browsers and apps that still send it.
   */
  app.post("/v1/me/voice/usage", signedIn, async (req, reply) => {
    parseBody(VoiceUsageRequest, req.body);
    return reply.status(204).send();
  });
}

/** How a sentence was pronounced: the assessment, else what the recognition heard. */
function registerPronunciation(app: FastifyInstance, ctx: VoiceCtx) {
  const { deps, signedIn, admit } = ctx;
  const { sql, router } = deps;
  /**
   * How a sentence was pronounced (16 kHz WAV, up to 30 s) against its text: with a pronunciation
   * assessment (Azure) per word and sound, else whether each word was recognised. Feedback for
   * practice, never a grade; nothing about the person's state is read from the voice.
   */
  app.post(
    "/v1/me/pronunciation",
    { ...signedIn, bodyLimit: MAX_ASSESS_BYTES + 1024 },
    async (req): Promise<PronunciationResult> => {
      const query = AssessPronunciationQuery.safeParse(req.query);
      if (!query.success) throw new HttpError(400, "validation_failed", "text and language (like en-GB) are needed");
      if (!Buffer.isBuffer(req.body) || req.body.length < 1000)
        throw new HttpError(415, "unsupported_media_type", "send the speech as audio/wav (16 kHz mono)");
      if (req.body.length > MAX_ASSESS_BYTES) throw new HttpError(413, "too_long", "at most 30 seconds");
      const user = req.user;
      const who = await listenerOf(sql, user, req.headers["accept-language"]);
      if (!who.allowed) throw new HttpError(403, "ai_not_enabled", "your organisation hasn't turned on the AI for you");
      // Feedback on how the person speaks: the organisation's switch "language feedback" (ADR 0291), before anything else.
      if (user.kind !== "account") await requireAiForUser(sql, user.sub, "feedback");
      const scope = scopeOf(user, who.platform);
      const started = Date.now();
      const record = (feature: string, purpose: "pronunciation.assess" | "transcription.dialog") =>
        user.kind === "account"
          ? undefined
          : (served: Parameters<typeof recordAudio>[1]["served"]) =>
              recordAudio(sql, {
                tenantId: user.tid,
                userId: user.sub,
                feature,
                purpose,
                platform: who.platform,
                served,
                latencyMs: Date.now() - started,
              });
      const assessor = await router.assessor(scope, record("pronunciation", "pronunciation.assess"));
      const transcriber = assessor
        ? null
        : await router.transcriber(
            scope,
            "transcription.dialog",
            record("pronunciation_heard", "transcription.dialog"),
          );
      if (!assessor && !transcriber)
        throw new HttpError(409, "speech_not_connected", "no speech recognition is set up for you");
      await admit(user, who.platform);
      try {
        if (assessor) return await assessor.assess(req.body, query.data.text, query.data.language);
        const file = join(tmpdir(), `pronunciation-${randomUUID()}.wav`);
        try {
          await writeFile(file, req.body);
          const heard = (await transcriber!.transcribe(file, query.data.language.slice(0, 2)))
            .map((s) => s.text)
            .join(" ")
            .trim();
          return heardAgainst(query.data.text, heard);
        } finally {
          await rm(file, { force: true });
        }
      } catch (err) {
        throw providerFailure(err);
      }
    },
  );
}
