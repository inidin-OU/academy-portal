// Deleting a whole course for good from the trash, and the titles its surviving records keep (ADR 0566).
import type { Tx } from "../db/client.js";
import { courseFileKeys } from "../compliance/course-files.js";

/**
 * Writes the course's title beside the records that outlive it: when it goes to the trash (readers there no longer see
 * the course) and again before it is deleted for good. Readers prefer the course's own title while it exists.
 */
export async function recordTitles(tx: Tx, courseId: string, title: string): Promise<void> {
  await tx`update training_requirements set course_title = ${title} where course_id = ${courseId}`;
  await tx`update badges set course_title = ${title} where course_id = ${courseId}`;
  await tx`update orders set course_title = ${title} where course_id = ${courseId}`;
  await tx`update course_feature_orders set course_title = ${title} where course_id = ${courseId}`;
}

/**
 * A whole course deleted for good from the trash (ADR 0566), by the trash's sweep (the job) or "Delete now". Runs in
 * the trash's transaction (`app.trash` on, row security of the organisation), after the entry was taken.
 *
 * What goes, by cascade from the course row: its sections, lessons, deep dives and choices, handouts, lesson pictures,
 * audio version, versions, translations' links, knowledge links and its index, enrolments, class assignments,
 * progress, answers, notes, ratings, evaluations, its certificate template, kit and feature grants. Its files in the
 * store are named before the rows go (compliance/course-files.ts) and returned for the caller to delete.
 *
 * What stays, with the course's title written beside it first: the rounds of required training and their
 * certificates (the requirement is ended), badges issued for it, purchases with their invoices and bought course
 * features (migration 0559 loosened their keys to `set null`). Live sessions, classes, hubs and lab projects that
 * pointed at it stay without it; a translation of it stays a course of its own.
 */
export async function purgeCourse(tx: Tx, tenantId: string, courseId: string): Promise<string[]> {
  const [course] = await tx<
    { id: string; title: string }[]
  >`select id, title from courses where id = ${courseId} for update`;
  if (!course) return [];

  // The records keep its title; the requirement ends.
  await recordTitles(tx, courseId, course.title);
  await tx`update training_requirements set archived_at = coalesce(archived_at, now()) where course_id = ${courseId}`;

  // Archived offers that once sold it forget it (their snapshot keeps what was sold); a live offer kept it from the
  // trash (lifecycle.ts), and a course in the trash can't be added to one.
  await tx`delete from course_offer_courses where course_id = ${courseId}`;
  // What learners did in LTI tools and imported packages points at its versions without a cascade: it goes with them.
  const versions = tx`select id from course_versions where course_id = ${courseId}`;
  await tx`delete from lti_resource_attempts where course_version_id in (${versions})`;
  await tx`delete from package_registrations where course_version_id in (${versions})`;

  const keys = await courseFileKeys(tx, [{ id: courseId, tenantId }]);
  // Its own lessons, sections and handouts that were in the trash on their own leave it with the course.
  await tx`
    delete from trash_items where tenant_id = ${tenantId} and (
      (kind = 'course_module' and item_id in (select id from course_modules where course_id = ${courseId}))
      or (kind = 'learning_object' and item_id in (
        select lo.id from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = ${courseId}))
      or (kind = 'course_file' and item_id in (select id from course_files where course_id = ${courseId})))`;
  await tx`delete from courses where id = ${courseId}`;
  return keys;
}
