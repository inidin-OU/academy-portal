/** Live captions: turning them on, speech pieces becoming lines, their translation and the transcript. */
import type { AiTranscriptionPurpose } from "@academy/contracts";
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  CaptionLanguageRequest,
  SetCaptionsRequest,
  topics,
  type CaptionLanguage,
  type SessionEvent,
  type Transcript,
  type TranscriptLine,
} from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import { limit } from "../../auth/ratelimit.js";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import type { TranscriptionProvider } from "../../media/transcription.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import { deeplFor } from "../translation/routes.js";
import { translateCached } from "../../integrations/deepl.js";
import * as repo from "./repo.js";
import { canSee, isModerator } from "./access.js";

const IdParams = z.object({ id: z.uuid() });
const F_TEXT = "live_transcript.text";
/** One piece of speech: a few seconds of 16 kHz mono WAV is well below this. */
const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
/** Who reads captions in which language, per session (refreshed while they're in the room). */
const wantsKey = (sessionId: string) => `live:captions:wants:${sessionId}`;
const WANTS_SECONDS = 4 * 3600;

interface Deps {
  sql: Sql;
  redis: Redis;
  hub: RealtimeHub;
  keyring: Keyring;
  config: Config;
  /** The organisation's speech recognition (its own, else the platform's). */
  speech: { forTenant(tenantId: string, purpose?: AiTranscriptionPurpose): Promise<TranscriptionProvider | null> };
}

/** A stored transcript line with its speaker's name, still encrypted. */
interface TranscriptRow {
  id: string;
  speakerId: string | null;
  speakerName: string | null;
  language: string;
  text: string;
  spokenAt: Date;
}

/** A DeepL target names its language first ("EN-GB" is English). */
const baseOf = (target: string) => target.split("-")[0]!.toLowerCase();

/**
 * Live captions, their translation and the transcript of a live session. The host turns captions
 * on and names the spoken language. While they're on, the browser of everyone speaking in the main
 * room sends short pieces of its own speech; the platform's speech recognition turns each into a
 * line, which goes to everyone in the room and into the transcript. People choose the language
 * they read captions in; lines are translated into those languages with the organisation's DeepL.
 */
export async function captionRoutes(app: FastifyInstance, deps: Deps) {
  const { sql, redis, hub, keyring, config, speech } = deps;
  app.addContentTypeParser(
    ["audio/wav", "audio/x-wav", "audio/webm"],
    { parseAs: "buffer", bodyLimit: MAX_AUDIO_BYTES },
    (_req: FastifyRequest, body, done) => done(null, body),
  );
  const authed = { preHandler: [app.authenticate] };

  const broadcast = (tenantId: string, sessionId: string, event: SessionEvent) =>
    hub
      .publish(topics.session(tenantId, sessionId), event)
      .catch((err) => app.log.error({ err }, "caption broadcast failed"));

  /** A session the caller may see (members of private rooms only: the user id lets their policy through). */
  async function visible(tx: Tx, user: Claims, id: string) {
    const s = await repo.getSession(tx, id, user.sub);
    if (s?.viewerRemoved) throw new HttpError(403, "removed", "you were removed from this session");
    if (!s || !canSee(s, user)) throw notFound("live session");
    return s;
  }

  const toLine = async (tx: Tx, tenantId: string, r: TranscriptRow): Promise<TranscriptLine> => ({
    id: r.id,
    speakerId: r.speakerId,
    speakerName: r.speakerName ?? "",
    language: r.language,
    text: await keyring.decrypt(tx, tenantId, F_TEXT, r.text).catch(() => "[encrypted; key unavailable]"),
    spokenAt: r.spokenAt.toISOString(),
  });

  /** Into every language someone in the room reads captions in, apart from the spoken one. */
  async function translateLine(tenantId: string, sessionId: string, line: TranscriptLine) {
    const targets = [...new Set(await redis.hvals(wantsKey(sessionId)))].filter(
      (l) => baseOf(l) !== line.language,
    ) as CaptionLanguage[];
    if (!targets.length) return;
    await withTenant(sql, { tenantId }, async (tx) => {
      const deepl = await deeplFor(tx, tenantId, { sql, keyring, config });
      for (const target of targets) {
        const [text] = await translateCached(tx, tenantId, deepl, [line.text], {
          target,
          source: line.language.toUpperCase(),
        });
        if (text)
          await broadcast(tenantId, sessionId, { kind: "caption_translation", id: line.id, language: target, text });
      }
    });
  }

  const c: CaptionContext = { sql, redis, keyring, config, speech, authed, broadcast, visible, toLine, translateLine };
  registerCaptionSettings(app, c);
  registerCaptionAudio(app, c);
  registerTranscript(app, c);
}

/** What the caption routes share: built once per registration (the helpers close over the app's services). */
interface CaptionContext {
  sql: Sql;
  redis: Redis;
  keyring: Keyring;
  config: Config;
  speech: Deps["speech"];
  authed: { preHandler: FastifyInstance["authenticate"][] };
  broadcast: (tenantId: string, sessionId: string, event: SessionEvent) => Promise<void>;
  visible: (tx: Tx, user: Claims, id: string) => Promise<repo.SessionRecord>;
  toLine: (tx: Tx, tenantId: string, r: TranscriptRow) => Promise<TranscriptLine>;
  translateLine: (tenantId: string, sessionId: string, line: TranscriptLine) => Promise<void>;
}

/** Turning captions on or off, and the language each person reads them in. */
function registerCaptionSettings(
  app: FastifyInstance,
  { sql, redis, speech, authed, broadcast, visible }: CaptionContext,
) {
  /** Host and admins (and presenters) turn captions on or off and name the spoken language. */
  app.put("/v1/live-sessions/:id/captions", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(SetCaptionsRequest, req.body);
    const user = req.user;
    if (body.on && !(await speech.forTenant(user.tid, "transcription.live")))
      throw new HttpError(409, "captions_unavailable", "connect a speech recognition under Admin → Integrations first");
    const captions = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await visible(tx, user, id);
      const presenter = (await repo.participants(tx, id)).some((p) => p.userId === user.sub && p.role === "presenter");
      if (!isModerator(s, user) && !presenter) throw forbidden();
      const language = body.language ?? s.captionsLanguage ?? null;
      if (body.on && !language) throw new HttpError(400, "language_required", "say which language is spoken");
      await tx`update live_sessions set captions_on = ${body.on}, captions_language = ${language} where id = ${id}`;
      return { on: body.on, language, keepDays: s.transcriptKeepDays };
    });
    await broadcast(user.tid, id, { kind: "captions", captions });
    return { captions };
  });

  /** The language I read captions in (null: as spoken). Kept while I'm in the room. */
  app.put("/v1/live-sessions/:id/captions/language", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { language } = parseBody(CaptionLanguageRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      await visible(tx, user, id);
      if (language) {
        const [deepl] = await tx`select 1 from integration_settings where provider = 'deepl'`;
        if (!deepl)
          throw new HttpError(
            409,
            "not_connected",
            "your organisation hasn't connected DeepL, so captions can't be translated",
          );
      }
    });
    if (language) {
      await redis.hset(wantsKey(id), user.sub, language);
      await redis.expire(wantsKey(id), WANTS_SECONDS);
    } else {
      await redis.hdel(wantsKey(id), user.sub);
    }
    return { language };
  });
}

/** The speech pieces that become caption lines. */
function registerCaptionAudio(app: FastifyInstance, c: CaptionContext) {
  const { sql, redis, keyring, speech, authed, broadcast, visible, translateLine } = c;
  /**
   * A piece of my own speech (WAV or WebM, a few seconds) while captions are on and I may speak in
   * the main room: recognised, sent to everyone as a line, kept in the transcript, and translated
   * into the languages people in the room read captions in.
   */
  app.post("/v1/live-sessions/:id/captions/audio", { ...authed, bodyLimit: MAX_AUDIO_BYTES }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const transcriber = await speech.forTenant(user.tid, "transcription.live");
    if (!transcriber)
      throw new HttpError(409, "captions_unavailable", "connect a speech recognition under Admin → Integrations first");
    if (!Buffer.isBuffer(req.body) || req.body.length < 1000)
      throw new HttpError(415, "unsupported_media_type", "send the speech as audio/wav or audio/webm");
    await limit(redis, `captions:${user.sub}`, 60, 60);
    const spoken = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await visible(tx, user, id);
      if (s.status !== "live") throw new HttpError(409, "not_live", "the session is not live");
      if (!s.captionsOn || !s.captionsLanguage) throw new HttpError(409, "captions_off", "captions are off");
      const me = (await repo.participants(tx, id)).find((p) => p.userId === user.sub);
      if (!me) throw forbidden();
      // Breakout rooms talk among themselves; the room's captions stay with the main room.
      if (me.breakoutRoom !== null) return null;
      if (me.role === "attendee" && !me.maySpeak) throw forbidden();
      // Once the session is recorded, the transcript is part of what is recorded: lines of people
      // the recording doesn't take in are shown live but not kept (ADR 0309).
      const keep = !(s.recordingRanAt || s.recordingStartedAt) || (await repo.recordableIds(tx, s)).includes(user.sub);
      return { language: s.captionsLanguage, keep };
    });
    if (!spoken) return reply.status(204).send();
    const { language, keep } = spoken;

    const ext = String(req.headers["content-type"]).includes("webm") ? "webm" : "wav";
    const file = join(tmpdir(), `caption-${randomUUID()}.${ext}`);
    let text: string;
    try {
      await writeFile(file, req.body);
      text = (await transcriber.transcribe(file, language))
        .map((s) => s.text)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
    } catch (err) {
      app.log.warn({ err }, "caption transcription failed");
      throw new HttpError(502, "transcription_failed", "the speech recognition didn't answer");
    } finally {
      await rm(file, { force: true });
    }
    if (!text) return reply.status(204).send();

    const line = !keep
      ? ({
          id: randomUUID(),
          speakerId: user.sub,
          speakerName: user.name,
          language,
          text,
          spokenAt: new Date().toISOString(),
        } satisfies TranscriptLine)
      : await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
          const [row] = await tx<{ id: string; spokenAt: Date }[]>`
        insert into live_transcript (tenant_id, session_id, speaker_id, language, text)
        values (${user.tid}, ${id}, ${user.sub}, ${language}, ${await keyring.encrypt(tx, user.tid, F_TEXT, text)})
        returning id, spoken_at
      `;
          return {
            id: row!.id,
            speakerId: user.sub,
            speakerName: user.name,
            language,
            text,
            spokenAt: row!.spokenAt.toISOString(),
          } satisfies TranscriptLine;
        });
    await broadcast(user.tid, id, { kind: "caption", line });
    void translateLine(user.tid, id, line).catch((err) => app.log.warn({ err }, "caption translation failed"));
    return reply.status(201).send({ line });
  });
}

/** The transcript, translated on request. */
function registerTranscript(app: FastifyInstance, { sql, keyring, config, authed, visible, toLine }: CaptionContext) {
  /**
   * The transcript: during the session for everyone who may see it; once it has ended, only for
   * those who took part and its moderators, until its period has passed (ADR 0333). With
   * `language`, translated (cached, so asking again costs nothing).
   */
  app.get("/v1/live-sessions/:id/transcript", authed, async (req): Promise<Transcript> => {
    const { id } = IdParams.parse(req.params);
    const { language } = z
      .object({ language: CaptionLanguageRequest.shape.language.unwrap().optional() })
      .parse(req.query);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await visible(tx, user, id);
      // Afterwards the transcript is for those who were there: what they said was said to them.
      if (
        s.status === "ended" &&
        !isModerator(s, user) &&
        !(await repo.participants(tx, id)).some((p) => p.userId === user.sub)
      )
        throw new HttpError(
          403,
          "transcript_participants_only",
          "after the session, only those who took part can read its transcript",
        );
      const rows = await tx<
        {
          id: string;
          speakerId: string | null;
          speakerName: string | null;
          language: string;
          text: string;
          spokenAt: Date;
        }[]
      >`
        select t.id, t.speaker_id, u.name as speaker_name, t.language, t.text, t.spoken_at
        from live_transcript t left join users u on u.id = t.speaker_id
        where t.session_id = ${id}
        order by t.spoken_at, t.id
      `;
      // A recorded session's transcript shows only the people the recording took in (and my own lines).
      const shownSpeakers = s.recordingRanAt ? new Set([...(await repo.recordableIds(tx, s)), user.sub]) : null;
      let lines = await Promise.all(
        rows
          .filter((r) => !shownSpeakers || (r.speakerId !== null && shownSpeakers.has(r.speakerId)))
          .map((r) => toLine(tx, user.tid, r)),
      );
      let shown = s.captionsLanguage ?? lines[0]?.language ?? "";
      if (language && lines.length) {
        const deepl = await deeplFor(tx, user.tid, { sql, keyring, config });
        const out = [...lines];
        // Lines in the asked-for language stay as they are; the rest are translated per source language.
        for (const source of [...new Set(lines.map((l) => l.language))].filter((l) => l !== baseOf(language))) {
          const idx = lines.map((l, i) => (l.language === source ? i : -1)).filter((i) => i >= 0);
          const translated = await translateCached(
            tx,
            user.tid,
            deepl,
            idx.map((i) => lines[i]!.text),
            { target: language, source: source.toUpperCase() },
          );
          idx.forEach((i, k) => (out[i] = { ...lines[i]!, text: translated[k] ?? lines[i]!.text }));
        }
        lines = out;
        shown = language;
      }
      return {
        session: {
          id: s.id,
          title: s.title,
          startedAt: s.startedAt?.toISOString() ?? null,
          endedAt: s.endedAt?.toISOString() ?? null,
        },
        lines,
        language: shown,
        keepDays: s.transcriptKeepDays,
        deletesAt: s.endedAt ? new Date(s.endedAt.getTime() + s.transcriptKeepDays * 86_400_000).toISOString() : null,
      };
    });
  });
}
