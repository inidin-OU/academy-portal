import type { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import {
  LiveRecordingSettings,
  RecordingConsentRequest,
  RecordingStateRequest,
  type LiveRecording,
  type RecordingConsents,
} from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { requireOwnSession } from "../../compliance/consents.js";
import { ingestVideo } from "../../media/ingest.js";
import { TooLargeError } from "../../storage/store.js";
import type { LiveContext } from "./context.js";
import { broadcast, pushStatus } from "./push.js";
import {
  attachRecording,
  consentCounts,
  decideRecordingConsent,
  recordingItem,
  recordingToWatch,
  setRecordingState,
  uploadableRecording,
} from "./recording.js";
import * as repo from "./repo.js";
import { IdParams } from "./schemas.js";

/** The organisation's period for recordings, and the host starting or stopping one. */
export function recordingSettingsRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, authed } = c;

  /** How long the organisation keeps live session recordings by default (shown to participants before they agree). */
  app.get(
    "/v1/admin/live-recordings",
    { preHandler: [app.authenticate, requirePermission("manageOrg")] },
    async (req): Promise<LiveRecordingSettings> => {
      const [t] = await withTenant(
        sql,
        { tenantId: req.user.tid },
        (tx) =>
          tx<
            { keepDays: number }[]
          >`select live_recording_keep_days as keep_days from tenants where id = ${req.user.tid}`,
      );
      return { keepDays: t!.keepDays };
    },
  );

  /** Changes the default period; sessions planned already keep theirs (their participants were shown it). */
  app.put(
    "/v1/admin/live-recordings",
    { preHandler: [app.authenticate, requirePermission("manageOrg")] },
    async (req): Promise<LiveRecordingSettings> => {
      const body = parseBody(LiveRecordingSettings, req.body);
      await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
        await tx`update tenants set live_recording_keep_days = ${body.keepDays} where id = ${req.user.tid}`;
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "live.recording_keep_days_set",
          details: { days: body.keepDays },
        });
      });
      return body;
    },
  );

  /**
   * The host starts or stops recording. The recording itself is made in the host's browser and
   * uploaded at the end; this tells everyone in the session that it runs.
   */
  app.post("/v1/live-sessions/:id/recording-state", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { recording } = parseBody(RecordingStateRequest, req.body);
    const user = req.user;
    const recordable = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) =>
      setRecordingState(tx, user, id, recording),
    );
    await pushStatus(c, user.tid, id);
    return { ok: true, recordable };
  });
}

/** Consent to being recorded, the recording to watch, and the host's upload of it. */
export function recordingRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, store, config, authed } = c;

  /**
   * A participant's own choice about being recorded (ADR 0309): agree to the words shown, or take
   * part without being recorded. Withdrawing (`agreed: false` after agreeing) works during the
   * session and afterwards; a recording the person is already in is then hidden from viewers.
   * Only the person, signed in themselves: never an access token, never someone else.
   */
  app.put("/v1/live-sessions/:id/recording-consent", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(RecordingConsentRequest, req.body);
    const user = req.user;
    requireOwnSession(user);
    const result = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) =>
      decideRecordingConsent(tx, user, id, body),
    );
    if (result.changed) await broadcast(c, user.tid, id, { kind: "recording_consents" });
    if (result.hidden) await pushStatus(c, user.tid, id);
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = (await repo.getSession(tx, id, user.sub))!;
      const me = (await repo.participants(tx, id)).find((p) => p.userId === user.sub);
      return { recordingConsent: await repo.myRecordingConsent(tx, s, user.sub, me?.role ?? null) };
    });
  });

  /**
   * For the recorder in the host's browser: who may be recorded right now (ADR 0309). Only the
   * people leading the session; nobody else learns who declined.
   */
  app.get("/v1/live-sessions/:id/recording-consents", authed, async (req): Promise<RecordingConsents> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) => consentCounts(tx, user, id));
  });

  /**
   * The recording to watch, for those who may see the session (for paid sessions: who booked it,
   * and the organisation's trainers). Course sessions' recordings are also in the course.
   */
  app.get("/v1/live-sessions/:id/recording", authed, async (req): Promise<{ recording: LiveRecording }> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const recording = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx): Promise<LiveRecording> =>
      recordingToWatch(tx, config, user, id),
    );
    return { recording };
  });

  app.put("/v1/live-sessions/:id/recording", { ...authed, bodyLimit: config.maxUploadBytes }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const contentType = String(req.headers["content-type"] ?? "").split(";")[0]!;
    if (!contentType.startsWith("video/"))
      throw new HttpError(415, "unsupported_media_type", "send the recording with a video/* content type");
    const s = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) =>
      uploadableRecording(tx, user, id),
    );

    // Recordings of course sessions become a video item in the course's "Live session recordings" module.
    const learningObjectId = await recordingItem(sql, user, s, id);

    let videoAssetId: string;
    try {
      ({ videoAssetId } = await ingestVideo(sql, store, {
        tenantId: user.tid,
        userId: user.sub,
        learningObjectId,
        filename: `${s.title}.webm`,
        contentType,
        language: "en",
        body: req.body as Readable,
        maxBytes: config.maxUploadBytes,
      }));
    } catch (err) {
      if (learningObjectId)
        await withTenant(
          sql,
          { tenantId: user.tid, userId: user.sub },
          (tx) => tx`delete from learning_objects where id = ${learningObjectId}`,
        );
      if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "recording is too large");
      throw err;
    }

    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) =>
      attachRecording(tx, user, id, videoAssetId, learningObjectId),
    );
    if (learningObjectId) await broadcast(c, user.tid, id, { kind: "recording", learningObjectId });
    return reply.status(202).send({ videoAssetId, learningObjectId });
  });
}
