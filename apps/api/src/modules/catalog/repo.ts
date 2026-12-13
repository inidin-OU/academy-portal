// The course catalog's queries: courses, modules and lessons as the routes read and change them.
import { randomBytes } from "node:crypto";
import type postgres from "postgres";
import type {
  CoverCredit,
  CourseBranchPoint,
  CourseDetail,
  CourseModule,
  CourseStatus,
  CourseSummary,
  CourseLanguage,
  LearningObject,
  LearningObjectType,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { trashInOrganisation } from "../../trash/trash.js";
import { memberDueSql } from "../../time/deadlines.js";

export * from "./branches.js";
import { classesOff, linkedWays, throughLink, withLink } from "./branches.js";

export interface CourseRow {
  id: string;
  kind?: "course" | "program";
  slug: string;
  title: string;
  summary: string;
  status: CourseStatus;
  createdAt: Date;
  publishedAt: Date | null;
  access: "organisation" | "restricted";
  listedPublicly: boolean;
  priceCents: number | null;
  currency: string;
  coverKey: string | null;
  coverCredit: CoverCredit | null;
  previewVideoId: string | null;
  ratingCount: number;
  ratingSum: number;
  aiGenerated?: boolean;
  dueAt?: Date | null;
  /** A language course (ADR 0204), where the query reads it. */
  targetLanguage?: string | null;
  instructionLanguage?: string | null;
  cefrLevel?: CourseLanguage["level"] | null;
  /** Paused and who archived it (ADR 0566), where the query reads them. */
  deactivatedAt?: Date | null;
  archiveReason?: "author" | "moderation" | null;
}

interface ModuleRow {
  id: string;
  courseId: string;
  title: string;
  position: number;
  /** Set on a way of a branch point (ADR 0559); null on the main path. */
  branchPointId?: string | null;
  teaser?: string;
  recommended?: boolean;
}

interface BranchPointRow {
  id: string;
  kind: "deepening" | "choice";
  title: string;
  minCount: number | null;
  position: number;
  anchorModuleId: string;
  anchorLearningObjectId: string | null;
  proposed: boolean;
}

interface LearningObjectRow {
  id: string;
  moduleId: string;
  type: LearningObjectType;
  title: string;
  position: number;
  durationSeconds: number;
  skillTags: string[];
  content: Record<string, unknown>;
}

/** Average stars to one decimal, from the totals kept on the course. */
export const ratingOf = (c: { ratingCount: number; ratingSum: number }) => ({
  ratingAverage: c.ratingCount ? Math.round((c.ratingSum / c.ratingCount) * 10) / 10 : null,
  ratingCount: c.ratingCount,
});

/** Covers are served by the API at /v1/<key> (see covers.ts). */
export const coverUrl = (key: string | null) => (key ? `/v1/${key}` : null);

/** Paused and who archived it (ADR 0566), when the query read them. */
const lifecycleOf = (c: CourseRow): Pick<CourseSummary, "deactivatedAt" | "archiveReason"> => ({
  ...(c.deactivatedAt !== undefined ? { deactivatedAt: c.deactivatedAt?.toISOString() ?? null } : {}),
  ...(c.archiveReason !== undefined ? { archiveReason: c.archiveReason } : {}),
});

export const toSummary = (c: CourseRow): CourseSummary => ({
  id: c.id,
  kind: c.kind ?? "course",
  slug: c.slug,
  title: c.title,
  summary: c.summary,
  status: c.status,
  createdAt: c.createdAt.toISOString(),
  publishedAt: c.publishedAt?.toISOString() ?? null,
  access: c.access,
  listedPublicly: c.listedPublicly,
  priceCents: c.priceCents,
  currency: c.currency,
  coverUrl: coverUrl(c.coverKey),
  coverCredit: c.coverKey ? (c.coverCredit ?? null) : null,
  previewVideoId: c.previewVideoId,
  aiGenerated: c.aiGenerated ?? false,
  ...ratingOf(c),
  ...(c.dueAt !== undefined ? { dueAt: c.dueAt?.toISOString() ?? null } : {}),
  ...lifecycleOf(c),
  ...(c.targetLanguage !== undefined
    ? {
        language: c.targetLanguage
          ? { target: c.targetLanguage, instruction: c.instructionLanguage ?? "en", level: c.cefrLevel ?? "A1" }
          : null,
      }
    : {}),
});

const toLearningObject = (lo: LearningObjectRow): LearningObject => ({
  id: lo.id,
  moduleId: lo.moduleId,
  type: lo.type,
  title: lo.title,
  position: lo.position,
  durationSeconds: lo.durationSeconds,
  skillTags: lo.skillTags,
  content: lo.content,
});

export function slugify(title: string): string {
  const s = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return s || "course";
}

/**
 * Staff see every course but a person's own made on request (ADR 0161) until they share it; learners
 * only the ones they may learn in, with their due date.
 */
export async function listCourses(tx: Tx, opts: { includeDrafts: boolean; userId?: string }): Promise<CourseSummary[]> {
  const rows = opts.includeDrafts
    ? await tx<
        CourseRow[]
      >`select * from courses where status <> 'archived' and (owner_user_id is null or owner_user_id = ${opts.userId ?? null}) order by created_at desc`
    : await tx<CourseRow[]>`
        select c.*, ${dueAtSql(tx, opts.userId!)} as due_at
        from courses c
        where c.status = 'published' and course_access(c.id, ${opts.userId!})
        order by c.published_at desc
      `;
  return rows.map(toSummary);
}

/**
 * The earliest due date for a person in a course: personal assignment, any of their classes, or an open required
 * training. A deadline given as a date ends at 24:00 of it in the person's zone (ADR 0535, W2).
 */
export const dueAtSql = (tx: Tx, userId: string) => tx`
  (select min(d) from (
     select ${memberDueSql(tx, "e", tx`${userId}::uuid`)} as d from course_enrollments e where e.course_id = c.id and e.user_id = ${userId} and e.status = 'active'
     union all
     select ${memberDueSql(tx, "a", tx`${userId}::uuid`)} from course_class_assignments a join class_members m on m.class_id = a.class_id
     where a.course_id = c.id and m.user_id = ${userId}
     union all
     select r.due_at from training_records r join training_requirements q on q.id = r.requirement_id
     where q.course_id = c.id and r.user_id = ${userId} and r.status = 'open'
   ) due)
`;

/** Whether a person may learn in a course (published, and open to them). Staff are checked by role, not here. */
export async function canAccess(tx: Tx, courseId: string, userId: string): Promise<boolean> {
  const [row] = await tx<{ ok: boolean }[]>`select course_access(${courseId}, ${userId}) as ok`;
  return row?.ok ?? false;
}

/**
 * A course with its main path in `modules` and its deep dives and choices in `branchPoints` (ADR 0559). Whoever
 * counts progress or completion reads `modules` (or the database's `course_counted_items`); whoever handles the
 * content as a whole (export, reset, the mentor's context) reads `allLearningObjects`.
 */
export async function getCourse(tx: Tx, id: string): Promise<CourseDetail | undefined> {
  const [course] = await tx<CourseRow[]>`select * from courses where id = ${id}`;
  if (!course) return undefined;
  const modules = await tx<ModuleRow[]>`
    select id, course_id, title, position, branch_point_id, teaser, recommended
    from course_modules where course_id = ${id} order by position
  `;
  const los = modules.length
    ? await tx<LearningObjectRow[]>`
        select id, module_id, type, title, position, duration_seconds, skill_tags, content
        from learning_objects where module_id in ${tx(modules.map((m) => m.id))}
        order by position
      `
    : [];
  const byModule = new Map<string, LearningObject[]>();
  for (const lo of los) {
    const list = byModule.get(lo.moduleId) ?? [];
    list.push(toLearningObject(lo));
    byModule.set(lo.moduleId, list);
  }
  const toModule = (m: ModuleRow): CourseModule => ({
    id: m.id,
    courseId: m.courseId,
    title: m.title,
    position: m.position,
    learningObjects: byModule.get(m.id) ?? [],
  });
  const outModules = modules.filter((m) => !m.branchPointId).map(toModule);
  const points = await tx<BranchPointRow[]>`
    select id, kind, title, min_count, position, anchor_module_id, anchor_learning_object_id, proposed
    from course_branch_points where course_id = ${id} order by position
  `;
  // A point whose module is in the trash went there with it (its ways too): it is not shown.
  const shown = points.filter((p) => outModules.some((m) => m.id === p.anchorModuleId));
  const [links, off] = [await linkedWays(tx, id), await classesOff(tx, id)];
  const branchPoints: CourseBranchPoint[] = shown.map((p) => {
    // A lesson in the trash or gone is no anchor any more: the point hangs at the end of its module then.
    const anchorModule = outModules.find((m) => m.id === p.anchorModuleId);
    const anchored = anchorModule?.learningObjects.some((lo) => lo.id === p.anchorLearningObjectId);
    return {
      id: p.id,
      kind: p.kind,
      title: p.title,
      minCount: p.minCount,
      position: p.position,
      anchor: { moduleId: p.anchorModuleId, learningObjectId: anchored ? p.anchorLearningObjectId : null },
      ways: modules
        .filter((m) => m.branchPointId === p.id)
        .map((m) =>
          withLink({ ...toModule(m), teaser: m.teaser ?? "", recommended: m.recommended ?? false }, links, off),
        ),
      ...(p.proposed ? { proposed: true as const } : {}),
    };
  });
  // A point whose ways are all in the trash is not shown; restoring a way brings it back.
  return { ...toSummary(course), modules: outModules, branchPoints: branchPoints.filter((p) => p.ways.length) };
}

export async function createCourse(
  tx: Tx,
  input: { tenantId: string; title: string; summary: string; createdBy: string; kind?: "course" | "program" },
): Promise<CourseSummary> {
  const base = slugify(input.title);
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${randomBytes(3).toString("hex")}`;
    const [row] = await tx<CourseRow[]>`
      insert into courses (tenant_id, slug, title, summary, created_by, kind)
      values (${input.tenantId}, ${slug}, ${input.title}, ${input.summary}, ${input.createdBy}, ${input.kind ?? "course"})
      on conflict (tenant_id, slug) do nothing
      returning *
    `;
    if (row) return toSummary(row);
  }
  throw new Error("could not allocate a unique course slug");
}

export async function addModule(
  tx: Tx,
  input: { tenantId: string; courseId: string; title: string },
): Promise<CourseModule> {
  // Lock the course row so concurrent inserts cannot claim the same position.
  await tx`select id from courses where id = ${input.courseId} for update`;
  const [row] = await tx<ModuleRow[]>`
    insert into course_modules (tenant_id, course_id, title, position)
    select ${input.tenantId}, ${input.courseId}, ${input.title}, coalesce(max(position), 0) + 1
    from course_modules where course_id = ${input.courseId}
    returning id, course_id, title, position
  `;
  await tx`update courses set updated_at = now() where id = ${input.courseId}`;
  return { ...row!, learningObjects: [] };
}

export async function addLearningObject(
  tx: Tx,
  input: {
    tenantId: string;
    moduleId: string;
    type: LearningObjectType;
    title: string;
    durationSeconds: number;
    skillTags: string[];
    content: Record<string, unknown>;
  },
): Promise<LearningObject> {
  const [mod] = await tx<{ linked: boolean }[]>`
    select linked_course_id is not null as linked from course_modules where id = ${input.moduleId} for update`;
  // A way that shows another course has no lessons of its own (ADR 0559 addendum).
  if (mod?.linked)
    throw new HttpError(409, "way_is_linked", "this way shows another course: it has no lessons of its own");
  const [row] = await tx<LearningObjectRow[]>`
    insert into learning_objects (tenant_id, module_id, type, title, position, duration_seconds, skill_tags, content)
    select ${input.tenantId}, ${input.moduleId}, ${input.type}, ${input.title}, coalesce(max(position), 0) + 1,
           ${input.durationSeconds}, ${tx.array(input.skillTags)}, ${tx.json(input.content as postgres.JSONValue)}
    from learning_objects where module_id = ${input.moduleId}
    returning id, module_id, type, title, position, duration_seconds, skill_tags, content
  `;
  await tx`
    update courses set updated_at = now()
    where id = (select course_id from course_modules where id = ${input.moduleId})
  `;
  return toLearningObject(row!);
}

export async function courseIdForModule(tx: Tx, moduleId: string): Promise<string | undefined> {
  const [row] = await tx<{ courseId: string }[]>`select course_id from course_modules where id = ${moduleId}`;
  return row?.courseId;
}

export async function markPublished(tx: Tx, id: string): Promise<CourseSummary> {
  const [row] = await tx<CourseRow[]>`
    update courses set status = 'published', published_at = coalesce(published_at, now()), updated_at = now()
    where id = ${id}
    returning *
  `;
  return toSummary(row!);
}

export async function getLearningObject(tx: Tx, id: string): Promise<LearningObject | undefined> {
  const [row] = await tx<LearningObjectRow[]>`
    select id, module_id, type, title, position, duration_seconds, skill_tags, content from learning_objects where id = ${id}
  `;
  return row ? toLearningObject(row) : undefined;
}

export async function updateLearningObject(
  tx: Tx,
  id: string,
  patch: { title?: string; durationSeconds?: number; skillTags?: string[]; content?: Record<string, unknown> },
): Promise<LearningObject> {
  const [row] = await tx<LearningObjectRow[]>`
    update learning_objects set
      title = coalesce(${patch.title ?? null}, title),
      duration_seconds = coalesce(${patch.durationSeconds ?? null}::int, duration_seconds),
      skill_tags = coalesce(${patch.skillTags ? tx.array(patch.skillTags) : null}::text[], skill_tags),
      content = coalesce(${patch.content ? tx.json(patch.content as postgres.JSONValue) : null}::jsonb, content)
    where id = ${id}
    returning id, module_id, type, title, position, duration_seconds, skill_tags, content
  `;
  return toLearningObject(row!);
}

export async function renameModule(tx: Tx, id: string, title: string): Promise<CourseModule | undefined> {
  const [row] = await tx<
    ModuleRow[]
  >`update course_modules set title = ${title} where id = ${id} returning id, course_id, title, position`;
  if (!row) return undefined;
  await tx`update courses set updated_at = now() where id = ${row.courseId}`;
  const los = await tx<LearningObjectRow[]>`
    select id, module_id, type, title, position, duration_seconds, skill_tags, content
    from learning_objects where module_id = ${id} order by position
  `;
  return { ...row, learningObjects: los.map(toLearningObject) };
}

/**
 * Moves a module with its learning objects to the trash (ADR 0326) and closes the gap in the
 * course's numbering. Learner progress, attempts and transcripts of its items stay until it is
 * deleted for good (then foreign keys cascade).
 */
export async function deleteModule(tx: Tx, id: string, deletedBy: string): Promise<{ courseId: string } | undefined> {
  const [mod] = await tx<(ModuleRow & { courseTitle: string; tenantId: string })[]>`
    select m.id, m.course_id, m.title, m.position, c.title as course_title, m.tenant_id from course_modules m join courses c on c.id = m.course_id where m.id = ${id}`;
  if (!mod) return undefined;
  await tx`select id from courses where id = ${mod.courseId} for update`;
  await clearPreviewOf(tx, mod.courseId, tx`select id from learning_objects where module_id = ${id}`);
  // To the trash, with its lessons (ADR 0326): learners' progress stays, the numbering closes the gap.
  await trashInOrganisation(tx, {
    tenantId: mod.tenantId,
    kind: "course_module",
    itemId: id,
    title: `${mod.title} · ${mod.courseTitle}`,
    ownerUserId: null,
    deletedBy,
    scope: "organisation",
  });
  // Two steps, so the unique (course_id, position) never sees two rows on one number.
  await tx`update course_modules set position = -position where course_id = ${mod.courseId} and position > ${mod.position}`;
  await tx`update course_modules set position = -position - 1 where course_id = ${mod.courseId} and position < 0`;
  await tx`update courses set updated_at = now() where id = ${mod.courseId}`;
  return { courseId: mod.courseId };
}

/** Moves a learning object to the trash (ADR 0326) and closes the gap in its module's numbering. */
export async function deleteLearningObject(
  tx: Tx,
  id: string,
  deletedBy: string,
): Promise<{ courseId: string } | undefined> {
  const [lo] = await tx<
    { moduleId: string; position: number; courseId: string; title: string; courseTitle: string; tenantId: string }[]
  >`
    select lo.module_id, lo.position, m.course_id, lo.title, c.title as course_title, lo.tenant_id
    from learning_objects lo join course_modules m on m.id = lo.module_id join courses c on c.id = m.course_id
    where lo.id = ${id}
  `;
  if (!lo) return undefined;
  await tx`select id from course_modules where id = ${lo.moduleId} for update`;
  await clearPreviewOf(tx, lo.courseId, tx`select ${id}::uuid`);
  // Learners' progress, attempts and package data stay with it until it is deleted for good.
  await trashInOrganisation(tx, {
    tenantId: lo.tenantId,
    kind: "learning_object",
    itemId: id,
    title: `${lo.title} · ${lo.courseTitle}`,
    ownerUserId: null,
    deletedBy,
    scope: "organisation",
  });
  await tx`update learning_objects set position = -position where module_id = ${lo.moduleId} and position > ${lo.position}`;
  await tx`update learning_objects set position = -position - 1 where module_id = ${lo.moduleId} and position < 0`;
  await tx`update courses set updated_at = now() where id = ${lo.courseId}`;
  return { courseId: lo.courseId };
}

/** The preview must stay one of the course's own videos: drop it when its item goes. */
async function clearPreviewOf(tx: Tx, courseId: string, learningObjectIds: postgres.PendingQuery<postgres.Row[]>) {
  await tx`
    update courses set preview_video_id = null
    where id = ${courseId}
      and preview_video_id in (select id from video_assets where learning_object_id in (${learningObjectIds}))
  `;
}

/** Course a learning object belongs to, with the fields visibility checks need. */
export async function learningObjectContext(
  tx: Tx,
  id: string,
  /** When given, `accessible` says whether this person may learn in the course. */
  userId?: string,
): Promise<
  { learningObject: LearningObject; courseId: string; courseStatus: CourseStatus; accessible: boolean } | undefined
> {
  const [row] = await tx<(LearningObjectRow & { courseId: string; courseStatus: CourseStatus; accessible: boolean })[]>`
    select lo.id, lo.module_id, lo.type, lo.title, lo.position, lo.duration_seconds, lo.skill_tags, lo.content,
           c.id as course_id, c.status as course_status,
           ${userId ? tx`course_access(c.id, ${userId}) and (m.branch_point_id is null or branch_visible(m.id, ${userId}))` : tx`c.status = 'published'`} as accessible
    from learning_objects lo
    join course_modules m on m.id = lo.module_id
    join courses c on c.id = m.course_id
    where lo.id = ${id}
  `;
  if (!row) return undefined;
  const direct = {
    learningObject: toLearningObject(row),
    courseId: row.courseId,
    courseStatus: row.courseStatus,
    accessible: row.accessible,
  };
  return userId && !row.accessible ? ((await throughLink(tx, id, userId)) ?? direct) : direct;
}

/** Changes the settings given (title, description, access, listing, price) and leaves the others; undefined when the course is unknown. */
export async function updateSettings(
  tx: Tx,
  id: string,
  s: {
    access?: "organisation" | "restricted";
    title?: string; // the slug stays, so links keep working
    summary?: string; // empty removes it
    listedPublicly?: boolean;
    priceCents?: number | null;
    currency?: string;
  },
): Promise<CourseSummary | undefined> {
  const [row] = await tx<CourseRow[]>`
    update courses set
      access = coalesce(${s.access ?? null}, access),
      title = coalesce(${s.title ?? null}, title),
      summary = coalesce(${s.summary ?? null}, summary),
      listed_publicly = coalesce(${s.listedPublicly ?? null}, listed_publicly),
      price_cents = ${s.priceCents === undefined ? tx`price_cents` : s.priceCents},
      currency = coalesce(${s.currency ?? null}, currency),
      updated_at = now()
    where id = ${id}
    returning *
  `;
  return row ? toSummary(row) : undefined;
}

/** Whether a recorded course version holds this object (video, presentation, whiteboard, diagram; ADR 0040). */
export async function inCourseVersion(tx: Tx, id: string): Promise<boolean> {
  const [row] = await tx<{ held: boolean }[]>`select in_course_version(${id}) as held`;
  return row?.held ?? false;
}
