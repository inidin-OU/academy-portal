import { can, type Claims } from "../auth/plugin.js";
import type postgres from "postgres";
import { withTenant, type Sql, type Tx } from "../db/client.js";

type Fragment = postgres.PendingQuery<postgres.Row[]>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * How often a person may have the organisation's lessons searched for a picture's address in a minute (the
 * fallback below reads every lesson of the organisation). Past it, the picture counts as not theirs until the
 * minute is over. Counted in this process: a brake on load, not a security boundary.
 */
export const FALLBACK_PER_MINUTE = 120;
const searches = new Map<string, { minute: number; n: number }>();
export function fallbackAllowed(who: string, now = Date.now()): boolean {
  const minute = Math.floor(now / 60_000);
  const seen = searches.get(who);
  if (!seen || seen.minute !== minute) {
    if (searches.size > 10_000) searches.clear();
    searches.set(who, { minute, n: 1 });
    return true;
  }
  seen.n += 1;
  return seen.n <= FALLBACK_PER_MINUTE;
}

/**
 * Whether a way that links the picture's course (ADR 0559 addendum) shows it, as the way's lessons are shown: a
 * published course A of the organisation (`through` says which A may be used) has a way linking the picture's course
 * that may be used now (course_link_ok) and, for a person, isn't hidden from them by their class (branch_visible); and
 * the lessons the way shows – the main path of the course's frozen version, lessons that still exist, as
 * course_link_lessons reads them – name the picture. The ways are found first; only their frozen versions are read.
 */
async function linkedShows(
  tx: Tx,
  p: { courseId: string; path: string; through: Fragment; userId?: string },
): Promise<boolean> {
  const ways = await tx<{ id: string }[]>`
    select w.id from course_modules w join courses a on a.id = w.course_id and a.status = 'published'
    where w.linked_course_id = ${p.courseId} and course_link_ok(w.id) and ${p.through}
      ${p.userId ? tx`and branch_visible(w.id, ${p.userId})` : tx``}`;
  if (!ways.length) return false;
  const [row] = await tx<{ ok: boolean }[]>`
    select exists (
      select 1 from course_modules w
      join course_versions v on v.id = w.linked_version_id
      cross join lateral jsonb_array_elements(v.snapshot -> 'modules') m(module)
      cross join lateral jsonb_array_elements(m.module -> 'learningObjects') x(l)
      where w.id = any(${ways.map((w) => w.id)}::uuid[]) and m.module -> 'branchPointId' is null
        and exists (select 1 from learning_objects e where e.id = (x.l ->> 'id')::uuid)
        and position(${p.path} in (x.l -> 'content')::text) > 0) as ok`;
  return row?.ok ?? false;
}

/**
 * Who sees a lesson's picture (`/v1/lesson-pictures/<organisation>/<course>/<name>`, ADR 0409): whoever may open the
 * course's lessons, as `studyable` decides for the lesson itself – a person of the organisation who teaches, or one
 * the course is open to (`course_access`); a platform account through its membership in the organisation; a guest
 * from a foreign LMS only in the course it launched. A course copied or translated from another one still names the
 * other course's pictures, so a picture is also seen by whoever may open a course of the same organisation whose
 * lessons name its address, and whoever may learn in a course whose way links the picture's course and shows it (ADR 0559
 * addendum). Nobody else, and no one from another organisation: the route answers 404 then, as for a
 * picture that doesn't exist.
 */
export async function mayViewLessonPicture(
  sql: Sql,
  viewer: Claims | undefined,
  picture: { tenantId: string; courseId: string; path: string },
): Promise<boolean> {
  const { tenantId, courseId, path } = picture;
  if (!viewer || !UUID.test(tenantId) || !UUID.test(courseId)) return false;
  // A guest from an LMS: the launched course of its own organisation, nothing else.
  if (viewer.lms) {
    const launched = viewer.lms.course;
    if (!launched || !UUID.test(launched) || viewer.tid !== tenantId) return false;
    if (launched === courseId) return true;
    return withTenant(sql, { tenantId }, async (tx) => {
      const [row] = await tx<{ ok: boolean }[]>`
        select exists (select 1 from learning_objects lo join course_modules m on m.id = lo.module_id
                       where m.course_id = ${launched} and position(${path} in lo.content::text) > 0) as ok`;
      return row?.ok || linkedShows(tx, { courseId, path, through: tx`a.id = ${launched}` });
    });
  }
  const own = viewer.kind !== "account" && viewer.tid === tenantId;
  if (own && can(viewer, "teach")) return true;
  return withTenant(sql, { tenantId }, async (tx) => {
    // The person in the picture's organisation: the session's own, or the account's membership there.
    let userId: string | null = own && UUID.test(viewer.sub) ? viewer.sub : null;
    if (!userId) {
      const accountId = viewer.kind === "account" ? viewer.sub : viewer.acc;
      if (!accountId || !UUID.test(accountId)) return false;
      const [member] = await tx<{ id: string }[]>`
        select id from users where tenant_id = ${tenantId} and account_id = ${accountId}
          and erased_at is null and suspended_at is null limit 1`;
      userId = member?.id ?? null;
    }
    if (!userId) return false;
    const [opened] = await tx<{ ok: boolean; knows: boolean }[]>`
      select course_access(${courseId}, ${userId}) as ok, course_knowledge_ok(${courseId}, ${userId}) as knows`;
    if (opened?.ok) return true;
    // Through a way linking the course: its ways are found by an index, their frozen versions read only then.
    const through = tx`course_access(a.id, ${userId})`;
    if (opened?.knows && (await linkedShows(tx, { courseId, path, through, userId }))) return true;
    if (!fallbackAllowed(userId)) return false;
    const [named] = await tx<{ ok: boolean }[]>`
      select exists (select 1 from learning_objects lo join course_modules m on m.id = lo.module_id
                     join courses c on c.id = m.course_id
                     where c.tenant_id = ${tenantId} and c.id <> ${courseId} and c.status = 'published'
                       and position(${path} in lo.content::text) > 0 and course_access(c.id, ${userId})) as ok`;
    return named?.ok ?? false;
  });
}
