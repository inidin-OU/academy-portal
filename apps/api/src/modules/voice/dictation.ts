/** Dictation: what a person speaks into an AI's input field, back as text, and their dictation settings. */
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import {
  DictationQuery,
  SaveDictationSettings,
  type DictationResponse,
  type MyDictationView,
  type MySpeechRecognitionView,
  type MyVoiceNoticeView,
} from "@academy/contracts";
import type { SpeechResolver } from "../../integrations/speech.js";
import { admitPlatformAi } from "../../auth/premium.js";
import type { Claims } from "../../auth/plugin.js";
import { limit } from "../../auth/ratelimit.js";
import { recordAudio } from "../../ai/audio.js";
import type { AiGateway } from "../../ai/gateway.js";
import type { AiRouter } from "../../ai/resolver.js";
import type { Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { withTenant } from "../../db/client.js";
import { intoLanguage, type IntoLanguageDeps } from "./into-language.js";
import { listenerOf } from "./listener.js";
import { admitVoice, spendVoice, voiceMinutes } from "./minutes.js";
import { DICTATIONS_PER_MINUTE, MAX_AUDIO_BYTES, MIN_AUDIO_BYTES, speechSetup, voiceNoticeView } from "./notice.js";
import { readChoices } from "../privacy-choices/routes.js";

const AUDIO_TYPES = ["audio/wav", "audio/x-wav", "audio/webm", "audio/ogg", "audio/mp4"];
const EXTENSIONS: Record<string, string> = { webm: "webm", ogg: "ogg", mp4: "m4a" };

interface Deps extends IntoLanguageDeps {
  sql: Sql;
  redis: Redis;
  gateway: AiGateway;
  router: AiRouter;
  /** Who transcribes recordings and live captions of the session's organisation (ADR 0318). */
  speech: Pick<SpeechResolver, "heardBy">;
}

/**
 * Dictation (ADR 0193): what a person speaks into an AI's input field (the companion, the canvas
 * and slide assistants, the course studio), as text they check before sending. Whose account, whose
 * AI (ADR 0109): the platform's speech recognition for platform accounts and the platform's own
 * learners, the organisation's for its own accounts, with no stepping in for one another. The audio
 * is not kept; each call counts as one AI request. What is said in the conversation mode
 * (`purpose=dialog`, ADR 0202) goes to its own task and counts its minutes. It is heard in the
 * language asked for, else in the person's portal language; text that comes back in another
 * language than the portal's is translated into it (ADR 0208).
 */
export async function dictationRoutes(app: FastifyInstance, deps: Deps) {
  app.addContentTypeParser(
    AUDIO_TYPES,
    { parseAs: "buffer", bodyLimit: MAX_AUDIO_BYTES },
    (_req: FastifyRequest, body, done) => done(null, body),
  );
  const ctx: DictationCtx = { deps, signedIn: { preHandler: [app.authenticateAccount] } };
  registerDictationSettings(app, ctx);
  registerDictationAudio(app, ctx);
}

/** What the dictation routes share: the dependencies and the signed-in guard, built once per registration. */
interface DictationCtx {
  deps: Deps;
  signedIn: { preHandler: FastifyInstance["authenticateAccount"][] };
}

/** Send right after dictating: kept with the account (platform sessions) or the organisation's user. */
async function autoSendOf(sql: Sql, user: Claims): Promise<boolean> {
  const [r] =
    user.kind === "account"
      ? await sql<{ on: boolean }[]>`select dictation_auto_send as on from accounts where id = ${user.sub}`
      : await withTenant(
          sql,
          { tenantId: user.tid },
          (tx) => tx<{ on: boolean }[]>`select dictation_auto_send as on from users where id = ${user.sub}`,
        );
  return r?.on ?? false;
}

/** What dictation offers me, the notice before the microphone, who hears me, and my auto-send choice. */
function registerDictationSettings(app: FastifyInstance, ctx: DictationCtx) {
  const { deps, signedIn } = ctx;
  const { sql, redis } = deps;
  app.get("/v1/me/dictation", signedIn, async (req): Promise<MyDictationView> => {
    const user = req.user;
    const setup = await speechSetup(deps, user, req.headers["accept-language"]);
    const autoSend = await autoSendOf(sql, user);
    const { limit: minuteLimit, used } = await voiceMinutes(sql, redis, user, setup.platform);
    const minutes = { limit: minuteLimit, used };
    if (!setup.allowed)
      return {
        available: false,
        whose: setup.whose,
        reason: "ai_not_offered",
        autoSend,
        minutes,
        realtime: false,
        agent: false,
        agentBlocked: null,
        vendors: [],
      };
    const { listens, realtime, agent, agentBlocked, vendors } = setup;
    return {
      available: listens,
      whose: setup.whose,
      reason: listens ? null : "no_speech_recognition",
      autoSend,
      minutes,
      realtime,
      agent,
      agentBlocked,
      vendors,
    };
  });

  /**
   * The notice before the microphone, for the learning app (ADR 0435): who hears me with what the
   * provider register says of them, a version per vendor that changes with what the notice says,
   * whether I saw that version, and the limits of speaking. The web app reads the same versions.
   */
  app.get("/v1/me/voice-notice", signedIn, async (req, reply): Promise<MyVoiceNoticeView> => {
    const choices = await readChoices(sql, req.user);
    void reply.header("cache-control", "no-store");
    return voiceNoticeView(
      deps,
      req.user,
      { at: choices.voiceNotices ?? {}, versions: choices.voiceNoticeVersions ?? {} },
      req.headers["accept-language"],
    );
  });

  /** My choice: send right after dictating, or check the text first (ADR 0202). */
  /**
   * Who turns speech into text in the session's organisation (ADR 0318): for the notice beside live
   * captions and the note on transcripts in the Studio. Vendor names only, no keys or addresses.
   */
  app.get("/v1/me/speech-recognition", signedIn, async (req): Promise<MySpeechRecognitionView> => ({
    media: await deps.speech.heardBy(req.user.tid, "transcription.media"),
    live: await deps.speech.heardBy(req.user.tid, "transcription.live"),
  }));

  app.put("/v1/me/dictation/settings", signedIn, async (req) => {
    const { autoSend } = parseBody(SaveDictationSettings, req.body);
    const user = req.user;
    if (user.kind === "account")
      await sql`update accounts set dictation_auto_send = ${autoSend} where id = ${user.sub}`;
    else
      await withTenant(
        sql,
        { tenantId: user.tid },
        (tx) => tx`update users set dictation_auto_send = ${autoSend} where id = ${user.sub}`,
      );
    return { autoSend };
  });
}

/** A spoken piece back as text: who may speak, whose recognition hears it, and the translation. */
function registerDictationAudio(app: FastifyInstance, ctx: DictationCtx) {
  const { deps, signedIn } = ctx;
  const { sql, redis } = deps;
  /** A spoken piece (WAV, WebM, Ogg or MP4 audio, up to two minutes) back as text. */
  app.post("/v1/me/dictation", { ...signedIn, bodyLimit: MAX_AUDIO_BYTES }, async (req): Promise<DictationResponse> => {
    const user = req.user;
    const query = DictationQuery.safeParse(req.query);
    if (!query.success) throw new HttpError(400, "validation_failed", "language: a language code like de or en-GB");
    if (!Buffer.isBuffer(req.body) || req.body.length < MIN_AUDIO_BYTES)
      throw new HttpError(
        415,
        "unsupported_media_type",
        "send the speech as audio/wav, audio/webm, audio/ogg or audio/mp4",
      );
    const who = await listenerOf(sql, user, req.headers["accept-language"]);
    if (!who.allowed) throw new HttpError(403, "ai_not_enabled", "your organisation hasn't turned on the AI for you");
    const dialog = query.data.purpose === "dialog";
    const minutes = dialog ? await voiceMinutes(sql, redis, user, who.platform) : null;
    if (minutes) admitVoice(minutes);
    const transcriber = await transcriberOf(deps, user, who.platform, dialog);
    await admitSpeaker(deps, user, who.platform);

    const type = String(req.headers["content-type"] ?? "");
    const ext = Object.entries(EXTENSIONS).find(([k]) => type.includes(k))?.[1] ?? "wav";
    const file = join(tmpdir(), `dictation-${randomUUID()}.${ext}`);
    try {
      await writeFile(file, req.body);
      const speaks = (query.data.language ?? who.language).slice(0, 2);
      const { text, came } = await heardText(deps, { transcriber, file, speaks, minutes, ext, body: req.body });
      // A language asked for (a language course's practice) stays as heard; otherwise the portal's language.
      if (query.data.language || !came || came === speaks || !text) return { text };
      const translated = await intoLanguage(deps, user, who.platform, { text, from: came, to: speaks });
      return translated ? { text: translated, heardIn: came } : { text };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      app.log.warn({ err }, "dictation failed");
      throw new HttpError(502, "transcription_failed", "the speech recognition didn't answer");
    } finally {
      await rm(file, { force: true });
    }
  });
}

type Transcriber = NonNullable<Awaited<ReturnType<AiRouter["transcriber"]>>>;

/**
 * Whose speech recognition hears the piece: dictation or the conversation mode's own task. Its use is
 * recorded with the organisation; platform sessions belong to no organisation, so there is no record.
 */
async function transcriberOf(deps: Deps, user: Claims, platform: boolean, dialog: boolean): Promise<Transcriber> {
  const { sql, router } = deps;
  const purpose = dialog ? "transcription.dialog" : "transcription.dictation";
  const started = Date.now();
  // Platform sessions belong to no organisation, so there is no organisation's record to keep it in.
  const transcriber = await router.transcriber(
    scopeOf(user, platform),
    purpose,
    user.kind === "account"
      ? undefined
      : (served) =>
          recordAudio(sql, {
            tenantId: user.tid,
            userId: user.sub,
            feature: dialog ? "voice_heard" : "dictation",
            purpose,
            platform,
            served,
            latencyMs: Date.now() - started,
          }),
  );
  if (!transcriber) throw new HttpError(409, "speech_not_connected", "no speech recognition is set up for you");
  return transcriber;
}

/** The per-minute limit, then the AI admission of the account or the organisation's user. */
async function admitSpeaker(deps: Deps, user: Claims, platform: boolean): Promise<void> {
  const { sql, redis, gateway } = deps;
  await limit(redis, `dictation:${user.sub}`, DICTATIONS_PER_MINUTE, 60);
  if (user.kind === "account") await admitPlatformAi(sql, redis, user.sub);
  else {
    // Help with what the person hands over now: open to minors like learning, and while they
    // restrict processing too, since nothing kept about them is read (ADR 0293).
    await gateway.admit(user.tid, user.sub, "assist");
    if (platform && user.acc) await admitPlatformAi(sql, redis, user.acc);
  }
}

/** One spoken piece written to a temporary file, with what hears it and the minutes it counts toward. */
interface SpokenPiece {
  transcriber: Transcriber;
  file: string;
  speaks: string;
  minutes: Awaited<ReturnType<typeof voiceMinutes>> | null;
  ext: string;
  body: Buffer;
}

/** The piece as one line of text and the language it was heard in; its length counts toward the minutes. */
async function heardText(deps: Deps, piece: SpokenPiece) {
  const { transcriber, file, speaks, minutes, ext, body } = piece;
  const { segments, language: came } = await transcriber.heard(file, speaks);
  // What was heard counts toward today's minutes: a WAV's length, else where its last segment ends.
  if (minutes)
    await spendVoice(
      deps.sql,
      deps.redis,
      minutes,
      ext === "wav" ? Math.max(0, body.length - 44) / 32_000 : (segments.at(-1)?.endMs ?? 0) / 1000,
    );
  const text = segments
    .map((s) => s.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return { text, came };
}

const scopeOf = (user: Claims, platform: boolean) => (platform ? null : user.tid);
