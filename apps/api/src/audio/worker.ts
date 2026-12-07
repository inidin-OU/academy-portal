import type { CourseAudioStyle } from "@academy/contracts";
import { featureReady, featuresDue, giveFeatureBack } from "../companion/features.js";
import { withTenant } from "../db/client.js";
import { FEATURE_STYLE, makeCourseAudio, type AudioDeps } from "./course-audio.js";

/**
 * Makes the audio versions that are due (ADR 0438), one after the other: the features people bought
 * for their own courses (ready, or given back when they can't be made) and the versions organisations
 * switched on for their courses (ready, or failed with the reason for their trainers).
 */
export async function makeDueAudio(deps: AudioDeps): Promise<number> {
  const { sql, log } = deps;
  let made = 0;
  for (const due of await featuresDue(sql, 5)) {
    const style = FEATURE_STYLE[due.feature];
    try {
      await makeCourseAudio(deps, due.courseId, style);
      await featureReady(sql, due.courseId, due.feature);
      made++;
    } catch (err) {
      log.error(
        { course: due.courseId, feature: due.feature, err: err instanceof Error ? err.message : String(err) },
        "course audio could not be made; given back",
      );
      const grants = await sql<
        { id: string }[]
      >`select id from course_feature_grants where course_id = ${due.courseId} and feature = ${due.feature} and status = 'ordered'`;
      for (const g of grants) await giveFeatureBack({ sql, config: deps.config, log }, g.id);
    }
  }
  const requests = await sql<{ courseId: string; style: CourseAudioStyle; tenantId: string }[]>`
    select course_id, style, tenant_id from course_audio_requests where status = 'ordered' order by created_at limit 5`;
  for (const r of requests) {
    try {
      await makeCourseAudio(deps, r.courseId, r.style);
      await withTenant(
        sql,
        { tenantId: r.tenantId },
        (tx) =>
          tx`update course_audio_requests set status = 'ready', ready_at = now(), error = null where course_id = ${r.courseId} and style = ${r.style}`,
      );
      made++;
    } catch (err) {
      const error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
      await withTenant(
        sql,
        { tenantId: r.tenantId },
        (tx) =>
          tx`update course_audio_requests set status = 'failed', error = ${error} where course_id = ${r.courseId} and style = ${r.style}`,
      );
    }
  }
  return made;
}
