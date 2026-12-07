/**
 * The live tutor's routes: trainers pick its avatar and voice and set it up per course, learners talk to it. One
 * registrar calls the parts below in route order; they share one context built per registration.
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  LiveTutorSettingsRequest,
  StartLiveTutorRequest,
  type AiAvatar,
  type AiPage,
  type AiVoice,
  type LiveTutorSession,
  type LiveTutorSettings,
  type LiveTutorState,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { can, requirePermission, type Claims } from "../../auth/plugin.js";
import { queueDeletion } from "../../integrations/provider-deletions.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import { canAccess } from "../catalog/repo.js";
import { ProviderError } from "../../integrations/http.js";
import type { LiveAvatar } from "../../integrations/liveavatar.js";
import { credentials, liveAvatarClient } from "../../integrations/settings.js";
import { tutorContext } from "../../integrations/tutor.js";
import { assertLiveAvatarUsable, withConsent } from "../../policy/likeness.js";
import type { MediaProxy } from "../../media/proxy.js";
import { requireLiveAvatar } from "../../policy/learner.js";
import { liveBlock, requireLiveApproval, requireRelayed } from "../../policy/live-providers.js";
import type { AiGateway } from "../../ai/gateway.js";
import type { AiRouter } from "../../ai/resolver.js";
import { avatarReadiness, endAvatar, liveMediaSetUp, startAvatar, type AvatarDeps } from "../../relay/avatar.js";
import { stopRelayed } from "../../relay/sessions.js";
import { memberDayStart } from "../../time/person.js";

const CourseParams = z.object({ id: z.uuid() });
const PageQuery = z.object({
  token: z.coerce.number().int().min(1).max(1000).optional(),
  own: z.enum(["1", "0"]).optional(),
});
/** Below this, a session isn't worth starting. */
const MIN_SECONDS = 30;

interface TutorRow {
  enabled: boolean;
  avatarId: string;
  voiceId: string | null;
  language: string;
  maxSessionMinutes: number;
  dailyMinutes: number;
  contextId: string | null;
  contextError: string | null;
  updatedAt: Date;
}

const str = (o: Record<string, unknown>, k: string) =>
  typeof o[k] === "string" && o[k] !== "" ? (o[k] as string) : null;

/** The tutor's settings as the course editor shows them; `platformMissing`: our media server or relay isn't set up. */
const view = (connected: boolean, row: TutorRow | undefined, platformMissing = false): LiveTutorSettings => ({
  connected,
  enabled: row?.enabled ?? false,
  avatarId: row?.avatarId ?? null,
  voiceId: row?.voiceId ?? null,
  language: row?.language ?? "en",
  maxSessionMinutes: row?.maxSessionMinutes ?? 10,
  dailyMinutes: row?.dailyMinutes ?? 30,
  // LITE mode (ADR 0335): the material goes into the voice's instructions per session, nothing to prepare at
  // LiveAvatar.
  contextReady: row?.enabled ?? false,
  contextError: null,
  updatedAt: row?.updatedAt.toISOString() ?? null,
  platformMissing,
});

/** The services the live tutor routes use. */
interface LiveTutorDeps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
  router: AiRouter;
  gateway: AiGateway;
  redis: Redis;
  proxy: MediaProxy;
}

/** The services, route options and course checks the route parts share, built once per registration. */
function liveTutorContext(
  app: FastifyInstance,
  { sql, keyring, config, router, gateway, redis, proxy }: LiveTutorDeps,
) {
  const avatarDeps: AvatarDeps = { sql, config, router, gateway, redis };
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  const authed = { preHandler: [app.authenticate] };

  const clientFor = async (tx: Tx, tenantId: string): Promise<LiveAvatar | null> => {
    const creds = await credentials(tx, tenantId, keyring, "liveavatar");
    return creds ? liveAvatarClient(config, creds.apiKey) : null;
  };
  /** An own avatar of a real person only with their recorded, unrevoked consent (ADR 0288). */
  const assertLikeness = async (
    tx: Tx,
    tenantId: string,
    client: LiveAvatar,
    avatarId: string,
    voiceId: string | null,
  ) => {
    const creds = await credentials(tx, tenantId, keyring, "liveavatar");
    if (creds) await assertLiveAvatarUsable(tx, { tenantId, client, apiKey: creds.apiKey, avatarId, voiceId });
  };
  const providerFailure = (err: unknown): never => {
    if (err instanceof ProviderError && err.unauthorized)
      throw new HttpError(409, "integration_key_invalid", "LiveAvatar no longer accepts the saved key");
    if (err instanceof ProviderError) throw new HttpError(502, "integration_provider", `LiveAvatar: ${err.message}`);
    throw err;
  };
  const tutorRow = async (tx: Tx, courseId: string) => {
    const [row] = await tx<TutorRow[]>`select * from course_live_tutors where course_id = ${courseId}`;
    return row;
  };
  /** Staff may use any course of the organisation; learners the courses open to them. */
  const assertAccess = async (tx: Tx, user: Claims, courseId: string) => {
    const [course] = await tx<{ status: string }[]>`select status from courses where id = ${courseId}`;
    if (!course) throw notFound("course");
    if (!can(user, "teach") && !(await canAccess(tx, courseId, user.sub)))
      throw new HttpError(403, "forbidden", "you have no access to this course");
  };
  /** Seconds this learner talked to the tutor of this course on their day (open sessions count as running). */
  const usedToday = async (tx: Tx, userId: string, courseId: string) => {
    const [row] = await tx<{ used: number }[]>`
      select coalesce(sum(coalesce(seconds, least(max_seconds, extract(epoch from now() - started_at)::int))), 0)::int as used
      from live_tutor_sessions
      where user_id = ${userId} and course_id = ${courseId} and started_at >= ${await memberDayStart(sql, redis, userId)}
    `;
    return row?.used ?? 0;
  };

  /** A context the earlier FULL mode left at LiveAvatar is deleted there: LITE mode needs none. */
  const dropContext = async (
    tx: Tx,
    tenantId: string,
    courseId: string,
    reason: "avatar_context_unused" | "live_tutor_off",
    by: string,
  ) => {
    const [left] = await tx<
      { contextId: string | null }[]
    >`select context_id from course_live_tutors where course_id = ${courseId} and context_id is not null`;
    if (!left?.contextId) return;
    await queueDeletion(tx, {
      tenantId,
      provider: "liveavatar",
      kind: "context",
      externalId: left.contextId,
      reason,
      requestedBy: by,
    });
    await tx`update course_live_tutors set context_id = null, context_hash = null, context_error = null where course_id = ${courseId}`;
  };

  return {
    sql,
    keyring,
    proxy,
    avatarDeps,
    authoring,
    authed,
    clientFor,
    assertLikeness,
    providerFailure,
    tutorRow,
    assertAccess,
    usedToday,
    dropContext,
  };
}

/** What the route parts share. */
type LiveTutorContext = ReturnType<typeof liveTutorContext>;

// ── Trainers: avatars, voices and the course's tutor ──────────────────────

/** The avatars and voices of the organisation's LiveAvatar account, for the course editor. */
function registerTutorCatalogue(
  app: FastifyInstance,
  { sql, proxy, authoring, clientFor, providerFailure }: LiveTutorContext,
) {
  app.get("/v1/live-tutor/avatars", authoring, async (req): Promise<AiPage<AiAvatar>> => {
    const q = PageQuery.parse(req.query);
    const page = q.token ?? 1;
    const client = await withTenant(sql, { tenantId: req.user.tid }, (tx) => clientFor(tx, req.user.tid));
    if (!client) throw new HttpError(409, "not_connected", "connect LiveAvatar under Admin → AI video first");
    const data = await (q.own === "1" ? client.ownAvatars(page) : client.avatars(page)).catch(providerFailure);
    const items = (data.results ?? [])
      .filter((a) => !a.status || a.status === "ACTIVE")
      .map((a): AiAvatar | null => {
        const id = str(a, "id");
        if (!id) return null;
        const voice = a.default_voice as { id?: string } | null | undefined;
        return {
          id,
          name: str(a, "name") ?? id,
          imageUrl: str(a, "preview_url"),
          videoUrl: null,
          gender: null,
          defaultVoiceId: voice?.id ?? null,
          own: q.own === "1",
        };
      })
      .filter((a): a is AiAvatar => a !== null);
    // Own avatars carry the consent of the person shown (ADR 0288).
    const marked = await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      withConsent(tx, "liveavatar", "avatar", items),
    );
    // The preview pictures through our API, never from LiveAvatar's host (ADR 0336).
    return {
      items: await proxy.items(marked, { imageUrl: "image" }, { tenantId: req.user.tid }),
      next: data.next ? String(page + 1) : null,
    };
  });

  app.get("/v1/live-tutor/voices", authoring, async (req): Promise<AiPage<AiVoice>> => {
    const q = PageQuery.parse(req.query);
    const page = q.token ?? 1;
    const client = await withTenant(sql, { tenantId: req.user.tid }, (tx) => clientFor(tx, req.user.tid));
    if (!client) throw new HttpError(409, "not_connected", "connect LiveAvatar under Admin → AI video first");
    const data = await client.voices(page).catch(providerFailure);
    const items = (data.results ?? [])
      .map((v): AiVoice | null => {
        const id = str(v, "id");
        return id
          ? { id, name: str(v, "name") ?? id, language: str(v, "language"), gender: str(v, "gender"), previewUrl: null }
          : null;
      })
      .filter((v): v is AiVoice => v !== null);
    const marked = await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      withConsent(tx, "liveavatar", "voice", items),
    );
    return { items: marked, next: data.next ? String(page + 1) : null };
  });
}

/** The course's tutor: read and save its settings. */
function registerTutorSettings(
  app: FastifyInstance,
  {
    sql,
    keyring,
    avatarDeps,
    authoring,
    clientFor,
    assertLikeness,
    tutorRow,
    assertAccess,
    dropContext,
  }: LiveTutorContext,
) {
  app.get("/v1/courses/:id/live-tutor/settings", authoring, async (req) => {
    const { id } = CourseParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await assertAccess(tx, user, id);
      const connected = Boolean(await credentials(tx, user.tid, keyring, "liveavatar"));
      return {
        tutor: view(connected, await tutorRow(tx, id), !(await liveMediaSetUp(avatarDeps))),
      };
    });
  });

  /**
   * Saves the tutor. The course material isn't handed to LiveAvatar (ADR 0335): a context made for the
   * earlier FULL mode is deleted there.
   */
  app.put("/v1/courses/:id/live-tutor/settings", authoring, async (req) => {
    const { id } = CourseParams.parse(req.params);
    const body = parseBody(LiveTutorSettingsRequest, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await assertAccess(tx, user, id);
      const client = await clientFor(tx, user.tid);
      if (!client) throw new HttpError(409, "not_connected", "connect LiveAvatar under Admin → AI video first");
      await assertLikeness(tx, user.tid, client, body.avatarId, body.voiceId || null);
      const languageChanged =
        await tx`select 1 from course_live_tutors where course_id = ${id} and language <> ${body.language}`;
      await tx`
        insert into course_live_tutors (course_id, tenant_id, enabled, avatar_id, voice_id, language, max_session_minutes, daily_minutes, updated_by)
        values (${id}, ${user.tid}, ${body.enabled}, ${body.avatarId}, ${body.voiceId || null}, ${body.language}, ${body.maxSessionMinutes}, ${body.dailyMinutes}, ${user.sub})
        on conflict (course_id) do update set enabled = excluded.enabled, avatar_id = excluded.avatar_id, voice_id = excluded.voice_id,
          language = excluded.language, max_session_minutes = excluded.max_session_minutes, daily_minutes = excluded.daily_minutes,
          updated_by = excluded.updated_by, updated_at = now()
      `;
      if (languageChanged.length) await tx`update course_live_tutors set context_hash = null where course_id = ${id}`;
      // Its context at LiveAvatar (the course material, FULL mode) goes (ADR 0315, 0335).
      await dropContext(tx, user.tid, id, body.enabled ? "avatar_context_unused" : "live_tutor_off", user.sub);
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "live_tutor.updated",
        target: `course:${id}`,
        details: { enabled: body.enabled },
      });
      return { tutor: view(true, await tutorRow(tx, id), !(await liveMediaSetUp(avatarDeps))) };
    });
  });
}

// ── Learners: talk to the tutor ───────────────────────────────────────────

/** Whether the tutor is there for this learner now, and how many minutes are left today. */
function registerTutorState(
  app: FastifyInstance,
  { sql, keyring, avatarDeps, authed, tutorRow, assertAccess, usedToday }: LiveTutorContext,
) {
  app.get("/v1/courses/:id/live-tutor", authed, async (req): Promise<LiveTutorState> => {
    const { id } = CourseParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await assertAccess(tx, user, id);
      const row = await tutorRow(tx, id);
      const connected = row?.enabled ? Boolean(await credentials(tx, user.tid, keyring, "liveavatar")) : false;
      if (!row?.enabled || !connected) return { available: false, remainingSeconds: 0, maxSessionSeconds: 0 };
      const blocked = await liveBlock(sql, user, user.tid, "liveavatar", "live_tutor");
      if (blocked) return { available: false, remainingSeconds: 0, maxSessionSeconds: 0, blocked };
      // Its voice (OpenAI Realtime, through our relay) and our media server (ADR 0335).
      const voice = await avatarReadiness(avatarDeps, user);
      if (voice.blocked) return { available: false, remainingSeconds: 0, maxSessionSeconds: 0, blocked: voice.blocked };
      if (!voice.ready)
        return { available: false, remainingSeconds: 0, maxSessionSeconds: 0, platformMissing: voice.platformMissing };
      const remaining = Math.max(0, row.dailyMinutes * 60 - (await usedToday(tx, user.sub, id)));
      return {
        available: true,
        remainingSeconds: remaining,
        maxSessionSeconds: Math.min(row.maxSessionMinutes * 60, remaining),
      };
    });
  });
}

/** Starts a session: an open one of the same learner ends first, then the avatar starts through our relay. */
function registerTutorSessionStart(
  app: FastifyInstance,
  {
    sql,
    avatarDeps,
    authed,
    clientFor,
    assertLikeness,
    tutorRow,
    assertAccess,
    usedToday,
    dropContext,
  }: LiveTutorContext,
) {
  app.post("/v1/courses/:id/live-tutor/sessions", authed, async (req, reply) => {
    // Not in the last half hour before a maintenance lock (ADR 0284).
    await app.maintenance?.assertNoNewWork();
    const { id } = CourseParams.parse(req.params);
    // Push to talk is the browser's: the microphone sends only while the button is held.
    parseBody(StartLiveTutorRequest, req.body ?? {});
    const user = req.user;
    // The learner rules first: not for minors, not while AI processing is restricted (the DPIA).
    await requireLiveAvatar(sql, user);
    const { session, left, client } = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await assertAccess(tx, user, id);
      const row = await tutorRow(tx, id);
      if (!row?.enabled) throw new HttpError(404, "not_found", "this course has no live tutor");
      const client = await clientFor(tx, user.tid);
      if (!client) throw new HttpError(409, "not_connected", "the live tutor is not available right now");
      // Only once the organisation approved LiveAvatar for it (ADR 0311).
      await requireLiveApproval(sql, user, user.tid, "liveavatar", "live_tutor");
      await assertLikeness(tx, user.tid, client, row.avatarId, row.voiceId);
      // Only through our own servers (ADR 0334); the avatar is relayed since ADR 0335.
      requireRelayed(user.tid, "liveavatar", "live_tutor");
      // Two tabs may start together. Serialize the change even when no earlier tutor row exists to lock.
      await tx`select pg_advisory_xact_lock(hashtextextended(${`live_tutor:${user.sub}:${id}`}, 0))`;
      // The old meter and tickets change together. Their node sees the stop only after the replacement commits.
      const left = await tx<{ id: string; externalId: string; seconds: number }[]>`
        update live_tutor_sessions set ended_at = statement_timestamp(), seconds = least(max_seconds, extract(epoch from statement_timestamp() - started_at)::int)
        where user_id = ${user.sub} and course_id = ${id} and ended_at is null
        returning id, external_id, seconds
      `;
      const remaining = row.dailyMinutes * 60 - (await usedToday(tx, user.sub, id));
      if (remaining < MIN_SECONDS)
        throw new HttpError(429, "tutor_quota", "you have used today's minutes with the live tutor");
      const maxSeconds = Math.min(row.maxSessionMinutes * 60, remaining);
      const known = await tutorContext(tx, id, row.language);
      if (!known) throw notFound("course");
      await dropContext(tx, user.tid, id, "avatar_context_unused", user.sub);
      const sessionId = randomUUID();
      const started = await startAvatar(avatarDeps, {
        user,
        client,
        sessionId,
        avatarId: row.avatarId,
        language: row.language,
        maxSeconds,
        instructions: known.prompt,
        opening: known.opening_text,
        replacing: { tx, refs: left.map((r) => r.id) },
      });
      await tx`
        insert into live_tutor_sessions (id, tenant_id, course_id, user_id, external_id, max_seconds, started_at)
        values (${sessionId}, ${user.tid}, ${id}, ${user.sub}, ${started.externalId}, ${maxSeconds}, statement_timestamp())
      `;
      return { session: { id: sessionId, ...started.view } satisfies LiveTutorSession, left, client };
    });
    for (const l of left) {
      await client
        .stopSession(l.externalId)
        .catch((err: unknown) => req.log.warn({ err }, "LiveAvatar session not stopped"));
      await endAvatar(avatarDeps, user, { sessionId: l.id, seconds: l.seconds, feature: "live_tutor" }, req.log).catch(
        (err: unknown) => req.log.warn({ err }, "live tutor: end not recorded"),
      );
    }
    return reply.status(201).send({ session });
  });
}

/** The route that ends a live tutor session. */
function registerTutorSessionEnd(app: FastifyInstance, { sql, avatarDeps, authed, clientFor }: LiveTutorContext) {
  /** Ends a session: its minutes count from start to now, at most its limit. */
  app.post("/v1/live-tutor/sessions/:id/end", authed, async (req) => {
    const { id } = CourseParams.parse(req.params);
    const user = req.user;
    const ended = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [row] = await tx<{ externalId: string; seconds: number }[]>`
        update live_tutor_sessions set ended_at = now(), seconds = least(max_seconds, extract(epoch from now() - started_at)::int)
        where id = ${id} and user_id = ${user.sub} and ended_at is null
        returning external_id, seconds
      `;
      return row ? { ...row, client: await clientFor(tx, user.tid) } : null;
    });
    if (ended) {
      // Our relay node ends the session within seconds, also with the browser still connected (ADR 0358);
      // this makes sure LiveAvatar stops billing too.
      await stopRelayed(sql, [id]);
      if (ended.client)
        void ended.client
          .stopSession(ended.externalId)
          .catch((err: unknown) => req.log.warn({ err }, "LiveAvatar session not stopped"));
      await endAvatar(
        avatarDeps,
        user,
        { sessionId: id, seconds: ended.seconds, feature: "live_tutor" },
        req.log,
      ).catch((err: unknown) => req.log.warn({ err }, "live tutor: end not recorded"));
    }
    return { ok: true, seconds: ended?.seconds ?? null };
  });
}

/**
 * The live tutor: a talking LiveAvatar in a course that answers from the course material. Trainers
 * set it up per course; learners with access to the course talk to it for limited minutes a day.
 * Through our servers only (ADR 0335): the browser watches the avatar in our LiveKit room and talks
 * to our relay node, which holds the conversation (OpenAI Realtime, the course material in its
 * instructions) and gives the avatar its voice. LiveAvatar renders the avatar (LITE mode) and gets
 * neither the person's voice nor the course material; the organisation's key stays here.
 */
export async function liveTutorRoutes(app: FastifyInstance, deps: LiveTutorDeps) {
  const ctx = liveTutorContext(app, deps);
  registerTutorCatalogue(app, ctx);
  registerTutorSettings(app, ctx);
  registerTutorState(app, ctx);
  registerTutorSessionStart(app, ctx);
  registerTutorSessionEnd(app, ctx);
}
