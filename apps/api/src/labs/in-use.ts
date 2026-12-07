/**
 * Which lab environment versions are in use (ADR 0517), as SQL for the queries that hand out builds and
 * tell nodes what to keep. No imports: node-images.ts and environments/ both read it.
 */

/** A class task holds its environment's version while not archived and until 30 days past its due date. */
export const TASK_RUNNING_DAYS = 30;
/** A project without a class task (learning on one's own) holds its version this long (plan E6). */
export const PROJECT_HOLD_DAYS = 90;

/** Whether the class task `t` still runs (a SQL condition on lab_class_tasks as t). */
export const TASK_RUNS = `(t.archived_at is null and (t.due_at is null or t.due_at > now() - interval '${TASK_RUNNING_DAYS} days'))`;

/** Whether the project `p` (with its task as t, left joined) still holds its version. */
export const PROJECT_HOLDS = `(p.trashed_at is null and case when p.task_id is null
    then coalesce(p.environment_pinned_at > now() - interval '${PROJECT_HOLD_DAYS} days', false)
    else coalesce(${TASK_RUNS}, false) end)`;

/**
 * The environment versions in use (SQL, one column `id`): every environment's newest (what new tasks and
 * projects take), and those running class tasks and projects hold. Only their images are built and kept
 * on the nodes, and only their bases.
 */
export const VERSIONS_IN_USE = `
  select id from (select distinct on (environment_id) id from lab_environment_versions order by environment_id, version desc) newest
  union select t.environment_version_id from lab_class_tasks t where t.environment_version_id is not null and ${TASK_RUNS}
  union select p.environment_version_id from lab_projects p left join lab_class_tasks t on t.id = p.task_id
    where p.environment_version_id is not null and ${PROJECT_HOLDS}`;

/** The environment images in use (SQL, one column `hash`). */
export const IMAGES_IN_USE = `select distinct v.hash from lab_environment_versions v where v.id in (${VERSIONS_IN_USE})`;

/** The platform's lab image versions the images in use build on (SQL, one column `version_id`). */
export const BASES_IN_USE = `select distinct unnest(e.bases) as version_id from lab_environment_images e where e.hash in (${IMAGES_IN_USE})`;
