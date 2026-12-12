// Recording a live session: who consents, who may be recorded and how long a recording is kept (ADR 0309).
import { createHash } from "node:crypto";
import type { z } from "zod";
import {
  LIVE_RECORDING_CONSENT,
  type LiveRecording,
  type RecordingConsentRequest,
  type RecordingConsents,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { can, type Claims } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import { audit } from "../../compliance/audit.js";
import { signMediaToken } from "../../media/tokens.js";
import * as catalog from "../catalog/repo.js";
import { isModerator, led, requireLive, visible } from "./access.js";
import * as repo from "./repo.js";

/** The SHA-256 of the recording consent's English words, as each record keeps it (ADR 0309). */
const RECORDING_CONSENT_HASH = createHash("sha256").update(LIVE_RECORDING_CONSENT.text).digest("hex");

/** The organisation's period for recordings, unless the session names its own. */
export async function keepDaysFor(tx: Tx, tenantId: string, requested: number | undefined): Promise<number> {
  if (requested !== undefined) return requested;
  const [t] = await tx<{ days: number }[]>`select live_recording_keep_days as days from tenants where id = ${tenantId}`;
  return t?.days ?? 90;
}

/** How the session is recorded, if at all: who it takes in, and for how long it is kept (ADR 0309). */
export async function planRecording(
  tx: Tx,
  tenantId: string,
  sessionId: string,
  body: { recordingMode: string; recordingScope: string; recordingKeepDays?: number },
) {
  const keep = body.recordingMode === "off" ? null : await keepDaysFor(tx, tenantId, body.recordingKeepDays);
  await tx`update live_sessions set recording_scope = ${body.recordingScope}, recording_keep_days = ${keep} where id = ${sessionId}`;
}

/** The host starts or stops recording; returns who may be recorded now. */
export async function setRecordingState(tx: Tx, user: Claims, id: string, recording: boolean) {
  const s = await led(tx, user, id);
  requireLive(s);
  if (recording && s.recordingMode === "off") throw new HttpError(409, "recording_off", "this session isn't recorded");
  if (recording && s.recordingVideoAssetId)
    throw new HttpError(409, "already_recorded", "this session already has a recording");
  if (recording) {
    // Whoever records agreed to the same words as everyone (ADR 0309).
    if ((await repo.recordingConsent(tx, id, user.sub))?.decision !== "agreed") {
      throw new HttpError(
        409,
        "recording_consent_first",
        "agree to being recorded yourself before you start the recording",
      );
    }
    if (s.recordingKeepDays === null && !s.recordingRanAt) {
      await tx`update live_sessions set recording_keep_days = ${await keepDaysFor(tx, user.tid, undefined)} where id = ${id}`;
    }
  }
  await tx`
    update live_sessions set recording_started_at = ${recording ? (s.recordingStartedAt ?? new Date()) : null},
      recording_ran_at = ${recording ? (s.recordingRanAt ?? new Date()) : s.recordingRanAt}
    where id = ${id}`;
  if (recording) await repo.markInRecording(tx, s);
  return repo.recordableIds(tx, s);
}

type ConsentBody = z.infer<typeof RecordingConsentRequest>;
type Participant = Awaited<ReturnType<typeof repo.participants>>[number];

/** Agreeing needs the room (the words are shown there), and a recording that takes the person in. */
function mayDecide(s: repo.SessionRecord, me: Participant | undefined) {
  if (s.recordingMode === "off") throw new HttpError(409, "recording_off", "this session isn't recorded");
  if (s.status === "ended" || s.status === "cancelled") throw new HttpError(409, "ended", "this session has ended");
  if (!me) throw new HttpError(409, "not_joined", "join the session first");
  if (!repo.recordingTakesIn(s.recordingScope, me.role))
    throw new HttpError(409, "not_recorded", "this session records only its presenters: you are not recorded");
}

/** Withdrawn while in a recording: the recording can't be cut per person, so it is hidden from viewers. */
async function hideIfWithdrawn(tx: Tx, user: Claims, id: string, s: repo.SessionRecord, agreed: boolean) {
  const [was] = await tx<{ inRecording: boolean }[]>`
    select coalesce(bool_or(in_recording), false) as in_recording from live_recording_consents where session_id = ${id} and user_id = ${user.sub}`;
  const hidden = !agreed && was!.inRecording && s.recordingHiddenAt === null;
  if (hidden) {
    await tx`update live_sessions set recording_hidden_at = now() where id = ${id}`;
    await audit(tx, {
      tenantId: user.tid,
      actorId: user.sub,
      action: "live.recording_hidden",
      target: id,
      details: { reason: "consent_withdrawn" },
    });
  }
  return hidden;
}

/**
 * A participant's own choice about being recorded (ADR 0309): agree to the words shown, or take
 * part without being recorded. Returns whether it changed and whether the recording is hidden now.
 */
export async function decideRecordingConsent(tx: Tx, user: Claims, id: string, body: ConsentBody) {
  // One decision at a time per person and session.
  await tx`select pg_advisory_xact_lock(hashtext(${`live-recording-consent:${id}:${user.sub}`}))`;
  const s = await visible(tx, user, id);
  const me = (await repo.participants(tx, id)).find((p) => p.userId === user.sub);
  const before = await repo.recordingConsent(tx, id, user.sub);
  // Agreeing needs the room (the words are shown there); withdrawing works afterwards too.
  if (body.agreed || !before) mayDecide(s, me);
  if (body.agreed && body.version !== LIVE_RECORDING_CONSENT.version) {
    throw new HttpError(
      409,
      "consent_text_changed",
      "the text of this consent changed; reload the page and read it again",
    );
  }
  const decision = body.agreed ? "agreed" : "declined";
  if (
    before?.decision === decision &&
    (decision === "declined" || before.textVersion === LIVE_RECORDING_CONSENT.version)
  )
    return { changed: false, hidden: false };
  let keepDays = s.recordingKeepDays;
  if (body.agreed && keepDays === null) {
    if (s.recordingVideoAssetId) throw new HttpError(409, "already_recorded", "this session already has a recording");
    keepDays = await keepDaysFor(tx, user.tid, undefined);
    await tx`update live_sessions set recording_keep_days = ${keepDays} where id = ${id}`;
  }
  if (before) await tx`update live_recording_consents set ended_at = now() where id = ${before.id}`;
  await tx`
    insert into live_recording_consents (tenant_id, session_id, user_id, decision, text_version, text_hash, keep_days, scope, locale, in_recording)
    values (${user.tid}, ${id}, ${user.sub}, ${decision}, ${LIVE_RECORDING_CONSENT.version}, ${RECORDING_CONSENT_HASH}, ${keepDays},
            ${s.recordingScope}, ${body.locale ?? null}, ${body.agreed && s.recordingStartedAt !== null})`;
  const hidden = await hideIfWithdrawn(tx, user, id, s, body.agreed);
  return { changed: true, hidden };
}

/** Who may be recorded right now, and how many agreed, declined or have not decided yet. */
export async function consentCounts(tx: Tx, user: Claims, id: string): Promise<RecordingConsents> {
  const s = await visible(tx, user, id);
  if (!isModerator(s, user)) throw forbidden();
  const recordable = await repo.recordableIds(tx, s);
  const people = (await repo.participants(tx, id)).filter((p) => repo.recordingTakesIn(s.recordingScope, p.role));
  const [c] = await tx<{ declined: number }[]>`
    select count(*)::int as declined from live_recording_consents c join live_participants p on p.session_id = c.session_id and p.user_id = c.user_id
    where c.session_id = ${id} and c.ended_at is null and c.decision = 'declined' and p.removed_at is null`;
  return {
    recordable,
    agreed: recordable.length,
    declined: c!.declined,
    pending: Math.max(0, people.length - recordable.length - c!.declined),
  };
}

/** The recording to watch, for those who may see the session (for paid sessions: who booked it, and trainers). */
export async function recordingToWatch(tx: Tx, config: Config, user: Claims, id: string): Promise<LiveRecording> {
  const s = await visible(tx, user, id);
  if (s.priceCents !== null && !s.viewerRegistered && !can(user, "teach") && !isModerator(s, user)) {
    throw new HttpError(402, "payment_required", "this session has to be booked first");
  }
  if (s.recordingExpiredAt)
    throw new HttpError(410, "recording_expired", "the recording's period passed and it was deleted");
  // Someone in it withdrew: only those who lead the session may still open it, to decide about it.
  if (s.recordingHiddenAt && !isModerator(s, user))
    throw new HttpError(410, "recording_hidden", "someone in this recording withdrew their consent: it is hidden");
  if (!s.recordingVideoAssetId) throw notFound("recording");
  const [v] = await tx<{ id: string; status: string; hlsKey: string | null; thumbnailKey: string | null }[]>`
    select id, status, hls_key, thumbnail_key from video_assets where id = ${s.recordingVideoAssetId}
  `;
  if (!v) throw notFound("recording");
  const hidden = s.recordingHiddenAt !== null;
  if (v.status === "failed") return { status: "failed", playbackUrl: null, posterUrl: null, hidden };
  if (v.status !== "ready" || !v.hlsKey) return { status: "processing", playbackUrl: null, posterUrl: null, hidden };
  const token = signMediaToken(config.keys.media, v.id, user.tid);
  return {
    status: "ready",
    playbackUrl: `/v1/media/${token}/hls/master.m3u8`,
    posterUrl: v.thumbnailKey ? `/v1/media/${token}/thumb.jpg` : null,
    hidden,
  };
}

/** The session whose recording the host uploads now: recorded, started, and with no recording yet. */
export async function uploadableRecording(tx: Tx, user: Claims, id: string) {
  const session = await led(tx, user, id);
  if (session.recordingMode === "off") throw new HttpError(409, "recording_off", "this session isn't recorded");
  if (session.status === "scheduled") throw new HttpError(409, "not_started", "nothing to record yet");
  if (session.recordingVideoAssetId)
    throw new HttpError(409, "already_recorded", "this session already has a recording");
  // Only what was recorded with the recording turned on, after the people in it agreed (ADR 0309).
  if (!session.recordingRanAt)
    throw new HttpError(409, "recording_never_started", "the recording was never started in this session");
  if (session.recordingExpiredAt)
    throw new HttpError(409, "recording_expired", "this session's recording was deleted after its period");
  return session;
}

/** Recordings of course sessions become a video item in the course's "Live session recordings" module. */
export async function recordingItem(sql: Sql, user: Claims, s: repo.SessionRecord, id: string) {
  if (!s.courseId) return null;
  return withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
    let [mod] = await tx<
      { id: string }[]
    >`select id from course_modules where course_id = ${s.courseId} and title = 'Live session recordings'`;
    if (!mod)
      mod = await catalog.addModule(tx, {
        tenantId: user.tid,
        courseId: s.courseId!,
        title: "Live session recordings",
      });
    const lo = await catalog.addLearningObject(tx, {
      tenantId: user.tid,
      moduleId: mod.id,
      type: "video",
      title: `${s.title} (recording)`,
      durationSeconds: 0,
      skillTags: [],
      content: { checkpoints: [], liveSessionId: id },
    });
    return lo.id;
  });
}

/** The uploaded video becomes the session's recording (and its course item's video). */
export async function attachRecording(
  tx: Tx,
  user: Claims,
  id: string,
  videoAssetId: string,
  learningObjectId: string | null,
) {
  if (learningObjectId) {
    await tx`update learning_objects set content = content || ${tx.json({ videoAssetId })} where id = ${learningObjectId}`;
  }
  await tx`
    update live_sessions set recording_video_asset_id = ${videoAssetId}, recording_learning_object_id = ${learningObjectId}, recording_started_at = null
    where id = ${id}
  `;
  await appendEvent(
    tx,
    user.tid,
    "session.recorded",
    { sessionId: id, videoAssetId, learningObjectId },
    `live-sessions/${id}`,
  );
}
