// Which stored files belong to courses that are about to be deleted for good, so they can be removed too.
import type { Tx } from "../db/client.js";

/**
 * The files in the store that belong to courses about to be deleted for good: the erasure of an account with its own
 * courses (ADR 0251) and a course deleted from the trash (ADR 0566). Read before the rows go; the caller queues the
 * keys (erasure_file_cleanup), so a file the store refuses is tried again. Nothing stays behind that a row named or
 * that lives in a course's own folder (`count-orphan-store-files.ts` counts what would).
 *
 * - the course's folders: cover pictures, handouts, pictures in lesson texts;
 * - packages of its lessons: SCORM and imported cmi5/xAPI/H5P packages (their rows go with the lessons);
 * - files learners handed in for its lessons (assignment submissions, one folder per person and lesson);
 * - episodes of its audio version that no other course uses: their rows are deleted here, with the file's key
 *   returned (an episode another course reads too stays in the cache).
 *
 * Media of the organisation's library a lesson shows (videos, slides, diagrams, whiteboards) are not the course's:
 * they stay, with their own trash. Runs in the deleting transaction, which sees every row of these courses.
 */
export async function courseFileKeys(tx: Tx, courses: { id: string; tenantId: string }[]): Promise<string[]> {
  if (!courses.length) return [];
  const ids = courses.map((c) => c.id);
  const keys = courses.flatMap((c) => [
    `covers/${c.tenantId}/${c.id}`,
    `course-files/${c.tenantId}/${c.id}`,
    // Lesson pictures (ADR 0562): their rows go with the course by cascade.
    `lesson-pictures/${c.tenantId}/${c.id}`,
  ]);
  const los = tx`select lo.id from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id in ${tx(ids)}`;
  const scorm = await tx<
    { id: string; tenantId: string }[]
  >`select p.id, p.tenant_id from scorm_packages p where p.learning_object_id in (${los})`;
  keys.push(...scorm.map((p) => `scorm/${p.tenantId}/${p.id}`));
  const packages = await tx<
    { id: string; tenantId: string }[]
  >`select p.id, p.tenant_id from learning_packages p where p.learning_object_id in (${los})`;
  keys.push(...packages.map((p) => `learning-packages/${p.tenantId}/${p.id}`));
  // `assignments/<organisation>/<person>/<lesson>`: one person's files for one lesson.
  const handedIn = await tx<{ tenantId: string; userId: string; learningObjectId: string }[]>`
    select distinct tenant_id, user_id, learning_object_id from assignment_submissions
    where learning_object_id in (${los}) and file_key is not null`;
  keys.push(...handedIn.map((s) => `assignments/${s.tenantId}/${s.userId}/${s.learningObjectId}`));
  // Their audio versions (ADR 0438): an episode only these courses use goes with its file.
  const episodes = await tx<{ id: string; storeKey: string | null }[]>`
    select e.id, e.store_key from audio_episodes e
    where e.id in (select episode_id from course_audio_items where course_id in ${tx(ids)})
      and not exists (select 1 from course_audio_items i where i.episode_id = e.id and i.course_id not in ${tx(ids)})`;
  if (episodes.length) {
    await tx`delete from course_audio_items where course_id in ${tx(ids)}`;
    await tx`delete from audio_episodes where id in ${tx(episodes.map((e) => e.id))}`;
  }
  keys.push(...episodes.flatMap((e) => (e.storeKey ? [e.storeKey] : [])));
  return keys;
}
