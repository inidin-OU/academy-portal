import { withTenant, type Sql } from "../../db/client.js";
import { audit } from "../../compliance/audit.js";
import { assetPrefix } from "../../media/pipeline.js";
import { showTrash } from "../../trash/trash.js";
import type { ObjectStore } from "../../storage/store.js";

/**
 * The period of live session recordings (ADR 0309): participants were told, before they agreed,
 * how many days after the session the recording is kept. Once that has passed, the video goes (with
 * its transcript, chapters and files); the session and its course item stay and say that the
 * recording was deleted. A retention hold of the organisation (all categories or "recordings")
 * keeps it. Recordings without a period (made before periods existed) are never touched here.
 * Runs every day, whether or not the organisation switched its own retention rules on.
 */
export async function purgeExpiredLiveRecordings(sql: Sql, store: ObjectStore, max = 50): Promise<number> {
  const due = await sql<{ id: string; tenantId: string; assetId: string }[]>`
    select s.id, s.tenant_id, s.recording_video_asset_id as asset_id from live_sessions s
    where s.recording_video_asset_id is not null and s.recording_keep_days is not null and s.recording_expired_at is null
      and s.status = 'ended' and s.ended_at + make_interval(days => s.recording_keep_days) < now()
      and not exists (select 1 from retention_holds h where h.tenant_id = s.tenant_id and h.released_at is null and (h.category is null or h.category = 'recordings'))
    order by s.ended_at limit ${max}`;
  let removed = 0;
  for (const d of due) {
    const gone = await withTenant(sql, { tenantId: d.tenantId, system: true }, async (tx) => {
      // Checked again in the transaction that deletes, in case the period or a hold changed meanwhile.
      const [s] = await tx<{ learningObjectId: string | null }[]>`
        select recording_learning_object_id as learning_object_id from live_sessions s
        where s.id = ${d.id} and s.recording_video_asset_id = ${d.assetId} and s.recording_expired_at is null and s.recording_keep_days is not null
          and s.ended_at + make_interval(days => s.recording_keep_days) < now()
          and not exists (select 1 from retention_holds h where h.released_at is null and (h.category is null or h.category = 'recordings'))
        for update`;
      if (!s) return false;
      await tx`update live_sessions set recording_expired_at = now(), recording_started_at = null where id = ${d.id}`;
      // The course item stays in its place, without the video.
      if (s.learningObjectId)
        await tx`update learning_objects set content = (content - 'videoAssetId') || ${tx.json({ recordingExpired: true })} where id = ${s.learningObjectId}`;
      // Also when it waits in the trash (ADR 0325): its period is the shorter promise.
      await showTrash(tx);
      await tx`delete from video_assets where id = ${d.assetId}`;
      await tx`delete from trash_items where kind = 'video' and item_id = ${d.assetId}`;
      await audit(tx, {
        tenantId: d.tenantId,
        actorId: null,
        action: "live.recording_expired",
        target: d.id,
        details: { videoAssetId: d.assetId },
      });
      return true;
    });
    if (!gone) continue;
    await store.deletePrefix(assetPrefix(d.tenantId, d.assetId));
    removed++;
  }
  return removed;
}

/**
 * The period of live captions' transcripts (ADR 0333): a transcript is what people said in the
 * session, so it lasts as long as the session's recording would (its own period, else the
 * organisation's), also when the session wasn't recorded. Once that has passed after the session
 * ended, its lines go; the session stays. A retention hold of the organisation (all categories or
 * "recordings") keeps them. Runs every day, whether or not the organisation switched its own
 * retention rules on.
 */
export async function purgeExpiredLiveTranscripts(sql: Sql, max = 50): Promise<number> {
  const due = await sql<{ id: string; tenantId: string }[]>`
    select s.id, s.tenant_id from live_sessions s join tenants t on t.id = s.tenant_id
    where s.status = 'ended' and s.ended_at + make_interval(days => coalesce(s.recording_keep_days, t.live_recording_keep_days)) < now()
      and exists (select 1 from live_transcript l where l.session_id = s.id)
      and not exists (select 1 from retention_holds h where h.tenant_id = s.tenant_id and h.released_at is null and (h.category is null or h.category = 'recordings'))
    order by s.ended_at limit ${max}`;
  let removed = 0;
  for (const d of due) {
    removed += await withTenant(sql, { tenantId: d.tenantId, system: true }, async (tx) => {
      // Checked again where it deletes, in case the period or a hold changed meanwhile.
      const [s] = await tx`
        select 1 from live_sessions s join tenants t on t.id = s.tenant_id
        where s.id = ${d.id} and s.status = 'ended' and s.ended_at + make_interval(days => coalesce(s.recording_keep_days, t.live_recording_keep_days)) < now()
          and not exists (select 1 from retention_holds h where h.released_at is null and (h.category is null or h.category = 'recordings'))
        for update of s`;
      if (!s) return 0;
      const lines = await tx`delete from live_transcript where session_id = ${d.id}`;
      await audit(tx, {
        tenantId: d.tenantId,
        actorId: null,
        action: "live.transcript_expired",
        target: d.id,
        details: { lines: lines.count },
      });
      return lines.count;
    });
  }
  return removed;
}
