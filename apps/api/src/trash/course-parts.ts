// Lessons and sections in the trash: taken out with their ways, put back at their place, and their files named.
import type { Tx } from "../db/client.js";
import { HttpError } from "../errors.js";

/**
 * Lessons and sections in the trash (ADR 0326). A lesson in the trash keeps its row, its number and
 * every learner's progress, quiz attempts and package data; the application role no longer sees it
 * (row policy, migration 0375), so the outline, learner views, progress totals, completion and what
 * a certificate requires all count without it. Its siblings close the gap. A section takes its
 * lessons along (marked at the same moment, without entries of their own). A restore puts it back
 * at its number, or at the end when the section has fewer parts by then; completions and
 * certificates issued in between stay. These run in the trash's transaction (`app.trash` on), so
 * every statement on siblings says `trashed_at is null` itself.
 */

/**
 * A section goes to the trash: its lessons that aren't there already go with it, and so do the deep dives and
 * choices that branch off it (ADR 0559) – their ways and lessons, marked at the same moment, without entries of
 * their own.
 */
export async function trashModuleItems(tx: Tx, moduleId: string): Promise<void> {
  await tx`
    update course_modules w set trashed_at = m.trashed_at from course_modules m, course_branch_points b
    where m.id = ${moduleId} and b.anchor_module_id = m.id and w.branch_point_id = b.id and w.trashed_at is null`;
  await tx`
    update learning_objects set trashed_at = m.trashed_at from course_modules m
    where learning_objects.module_id = m.id and learning_objects.trashed_at is null
      and (m.id = ${moduleId} or m.branch_point_id in (select id from course_branch_points where anchor_module_id = ${moduleId}))`;
}

/** Ways of the branch points that hang at a section (ADR 0559). */
const waysAt = (tx: Tx, moduleId: string) =>
  tx`select w.id from course_modules w join course_branch_points b on b.id = w.branch_point_id where b.anchor_module_id = ${moduleId}`;

/** The course a lesson or section belongs to. */
export async function courseOfPart(
  tx: Tx,
  kind: "learning_object" | "course_module",
  id: string,
): Promise<string | null> {
  const [row] =
    kind === "course_module"
      ? await tx<{ courseId: string }[]>`select course_id from course_modules where id = ${id}`
      : await tx<
          { courseId: string }[]
        >`select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = ${id}`;
  return row?.courseId ?? null;
}

/**
 * The store folders of the SCORM packages of a lesson or of a section's lessons, and the files learners handed in for
 * them (`assignments/<organisation>/<person>/<lesson>`, ADR 0566): their rows go with the lesson. Imported cmi5, xAPI
 * and H5P packages stay, with what learners did in them, as evidence of past rounds (ADR 0075).
 */
export async function coursePartFiles(
  tx: Tx,
  tenantId: string,
  kind: "learning_object" | "course_module",
  id: string,
): Promise<string[]> {
  // A section takes the ways branching off it along (ADR 0559): their packages go too.
  const los =
    kind === "course_module"
      ? tx`select id from learning_objects where module_id = ${id} or module_id in (${waysAt(tx, id)})`
      : tx`select ${id}::uuid`;
  const scorm = await tx<{ id: string }[]>`select id from scorm_packages where learning_object_id in (${los})`;
  const handedIn = await tx<{ userId: string; learningObjectId: string }[]>`
    select distinct user_id, learning_object_id from assignment_submissions where learning_object_id in (${los}) and file_key is not null`;
  return [
    ...scorm.map((p) => `scorm/${tenantId}/${p.id}`),
    ...handedIn.map((s) => `assignments/${tenantId}/${s.userId}/${s.learningObjectId}`),
  ];
}

/** Makes room at `position` among the visible parts under `parent`: those from there on move one down. */
async function makeRoom(
  tx: Tx,
  table: "learning_objects" | "course_modules",
  parent: "module_id" | "course_id",
  parentId: string,
  position: number,
) {
  // Two steps, so the unique numbering never sees two rows on one number.
  await tx.unsafe(
    `update ${table} set position = -position - 1 where ${parent} = $1 and position >= $2 and trashed_at is null`,
    [parentId, position],
  );
  await tx.unsafe(
    `update ${table} set position = -position where ${parent} = $1 and position < 0 and trashed_at is null`,
    [parentId],
  );
}

/**
 * Puts a lesson or section back at its number. Answers the course, or null when the part is gone.
 * A lesson whose section is in the trash comes back with the section, not alone.
 */
export async function restoreCoursePart(
  tx: Tx,
  kind: "learning_object" | "course_module",
  id: string,
): Promise<string | null> {
  if (kind === "learning_object") {
    const [lo] = await tx<{ moduleId: string; position: number; courseId: string; moduleTrashed: Date | null }[]>`
      select lo.module_id, lo.position, m.course_id, m.trashed_at as module_trashed
      from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = ${id} and lo.trashed_at is not null`;
    if (!lo) return null;
    if (lo.moduleTrashed)
      throw new HttpError(409, "trash_section_first", "its section is in the trash: restore the section first");
    await tx`select id from course_modules where id = ${lo.moduleId} for update`;
    const [count] = await tx<
      { n: number }[]
    >`select count(*)::int as n from learning_objects where module_id = ${lo.moduleId} and trashed_at is null`;
    const position = Math.min(lo.position, count!.n + 1);
    await makeRoom(tx, "learning_objects", "module_id", lo.moduleId, position);
    await tx`update learning_objects set trashed_at = null, position = ${position} where id = ${id}`;
    await tx`update courses set updated_at = now() where id = ${lo.courseId}`;
    return lo.courseId;
  }
  const [mod] = await tx<{ courseId: string; position: number; anchorTrashed: Date | null }[]>`
    select m.course_id, m.position, a.trashed_at as anchor_trashed
    from course_modules m
    left join course_branch_points b on b.id = m.branch_point_id
    left join course_modules a on a.id = b.anchor_module_id
    where m.id = ${id} and m.trashed_at is not null`;
  if (!mod) return null;
  // A way of a deep dive or choice whose section is in the trash comes back with that section (ADR 0559).
  if (mod.anchorTrashed)
    throw new HttpError(409, "trash_section_first", "its section is in the trash: restore the section first");
  await tx`select id from courses where id = ${mod.courseId} for update`;
  const [count] = await tx<
    { n: number }[]
  >`select count(*)::int as n from course_modules where course_id = ${mod.courseId} and trashed_at is null`;
  const position = Math.min(mod.position, count!.n + 1);
  await makeRoom(tx, "course_modules", "course_id", mod.courseId, position);
  await tx`update course_modules set trashed_at = null, position = ${position} where id = ${id}`;
  // The ways branching off it come back with it (ADR 0559), after the course's visible parts, in their order;
  // a way deleted on its own before stays in the trash.
  const ways = await tx<{ id: string }[]>`
    select w.id from course_modules w join course_branch_points b on b.id = w.branch_point_id
    where b.anchor_module_id = ${id} and w.trashed_at is not null
      and not exists (select 1 from trash_items t where t.kind = 'course_module' and t.item_id = w.id)
    order by w.position`;
  for (const w of ways)
    await tx`
      update course_modules set trashed_at = null, position = (
        select coalesce(max(position), 0) + 1 from course_modules where course_id = ${mod.courseId} and trashed_at is null)
      where id = ${w.id}`;
  // Its lessons come back with it, except those deleted on their own before: they stay in the trash.
  await tx`
    update learning_objects set trashed_at = null
    where (module_id = ${id} or module_id in ${tx(ways.length ? ways.map((w) => w.id) : ["00000000-0000-0000-0000-000000000000"])})
      and trashed_at is not null
      and not exists (select 1 from trash_items t where t.kind = 'learning_object' and t.item_id = learning_objects.id)`;
  await tx`update courses set updated_at = now() where id = ${mod.courseId}`;
  return mod.courseId;
}
