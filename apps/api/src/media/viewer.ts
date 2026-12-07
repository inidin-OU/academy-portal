import type { Claims } from "../auth/plugin.js";
import { withTenant, type Sql } from "../db/client.js";
import type { MediaClaims, TokenPurpose } from "./tokens.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether this sign-in may use a media token (ADR 0337): only people of the token's organisation —
 * a session there, or a platform account with a membership there (a free learner in its course,
 * from their own session or the learning app). A listed course's preview film is open to anyone
 * signed in (its token says so, signed). A token copied to someone else's sign-in opens nothing.
 *
 * A session from a foreign LMS (cmi5, LTI) opens only what belongs to the course it launched
 * (ADR 0429), whatever else the token would open: `purpose` says what the
 * token's asset is, so it can be traced to its course.
 */
export async function mayViewMedia(
  sql: Sql,
  viewer: Claims | undefined,
  claims: MediaClaims,
  purpose: TokenPurpose,
): Promise<boolean> {
  if (!viewer) return false;
  if (viewer.lms) return inLaunchedCourse(sql, viewer, claims, purpose);
  if (claims.o === 1) return true;
  if (viewer.kind !== "account" && viewer.tid === claims.t) return true;
  if (!UUID.test(viewer.sub) || !UUID.test(claims.t)) return false;
  let accountId: string | null = viewer.kind === "account" ? viewer.sub : null;
  if (!accountId) {
    if (!viewer.tid || !UUID.test(viewer.tid)) return false;
    const [u] = await sql<
      { accountId: string | null }[]
    >`select account_id from users where id = ${viewer.sub} and tenant_id = ${viewer.tid}`;
    accountId = u?.accountId ?? null;
  }
  if (!accountId) return false;
  const [member] = await sql`
    select 1 from users where tenant_id = ${claims.t} and account_id = ${accountId} and erased_at is null and suspended_at is null limit 1
  `;
  return !!member;
}

/**
 * Whether the token's asset belongs to the course an LMS session launched: a handout of
 * it; a film of one of its lessons, its preview film, or a film one of its lessons or their
 * presentations shows; a presentation one of its lessons shows; a SCORM, cmi5, xAPI or H5P package
 * of one of its lessons – its own, and those of courses its ways link (ADR 0559 addendum). Files of live sessions
 * and of submissions are never a guest's. An LMS
 * instructor choosing a course (`picker`) has no course and opens nothing.
 */
export async function inLaunchedCourse(
  sql: Sql,
  viewer: Claims,
  claims: MediaClaims,
  purpose: TokenPurpose,
): Promise<boolean> {
  const course = viewer.lms?.course;
  const asset = claims.a;
  if (!course || !UUID.test(course) || viewer.tid !== claims.t || !UUID.test(claims.t) || !UUID.test(asset))
    return false;
  // A lesson "shows" an asset whose id its content names (as auth/lms-guests.ts decides for `content`).
  const named = asset.toLowerCase();
  const [row] = await withTenant(sql, { tenantId: claims.t }, (tx) => {
    switch (purpose) {
      case "course_file":
        return tx<
          { ok: boolean }[]
        >`select exists (select 1 from course_files where id = ${asset} and course_id = ${course}) as ok`;
      case "scorm":
        return tx<{ ok: boolean }[]>`
          select exists (select 1 from scorm_packages p
                         where p.id = ${asset} and p.learning_object_id in (select course_lesson_ids(${course}))) as ok`;
      case "learning_package":
        return tx<{ ok: boolean }[]>`
          select exists (select 1 from learning_packages p
                         where p.id = ${asset} and p.learning_object_id in (select course_lesson_ids(${course}))) as ok`;
      case "presentation":
        return tx<{ ok: boolean }[]>`
          select exists (select 1 from learning_objects lo where lo.id in (select course_lesson_ids(${course}))
                         and position(${named} in lower(lo.content::text)) > 0) as ok`;
      case "media":
        return tx<{ ok: boolean }[]>`
          with lessons as (select lo.id, lo.type, lo.content from learning_objects lo where lo.id in (select course_lesson_ids(${course})))
          select exists (select 1 from video_assets v join lessons l on l.id = v.learning_object_id where v.id = ${asset})
              or exists (select 1 from courses where id = ${course} and preview_video_id = ${asset})
              or exists (select 1 from lessons l where position(${named} in lower(l.content::text)) > 0)
              or exists (select 1 from lessons l join presentations p on p.id::text = l.content ->> 'presentationId'
                         where position(${named} in lower(coalesce(p.deck::text, ''))) > 0) as ok`;
      default:
        // live_file, submission_file: nothing of a guest's.
        return tx<{ ok: boolean }[]>`select false as ok`;
    }
  });
  return row?.ok ?? false;
}
