import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  ChooseWayRequest,
  type CourseBranchProgress,
  type CourseDetail,
  type CourseNextStep,
  type CourseProgress,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { can } from "../../auth/plugin.js";
import * as catalog from "../catalog/repo.js";

const IdParams = z.object({ id: z.uuid() });
const WayParams = z.object({ id: z.uuid(), wayId: z.uuid() });

/** What a person chose and completed at each branch point of a course (ADR 0559). */
async function branchProgress(
  tx: Tx,
  course: CourseDetail,
  userId: string,
  completed: ReadonlySet<string>,
): Promise<{ chosen: Set<string>; branches: CourseBranchProgress[] }> {
  const points = course.branchPoints ?? [];
  const wayIds = points.flatMap((p) => p.ways.map((w) => w.id));
  const rows = wayIds.length
    ? await tx<{ moduleId: string }[]>`
        select module_id from course_branch_choices where user_id = ${userId} and module_id in ${tx(wayIds)}`
    : [];
  const chosen = new Set(rows.map((r) => r.moduleId));
  const branches = points.map((p) => ({
    branchPointId: p.id,
    chosenWayIds: p.ways.filter((w) => chosen.has(w.id)).map((w) => w.id),
    completedWayIds: p.ways
      .filter((w) => w.learningObjects.length > 0 && w.learningObjects.every((lo) => completed.has(lo.id)))
      .map((w) => w.id),
  }));
  return { chosen, branches };
}

/** The next step on a person's path: the first lesson not done, else a way of a choice still open (ADR 0559). */
function nextOnPath(
  course: CourseDetail,
  path: string[],
  completed: ReadonlySet<string>,
  branches: CourseBranchProgress[],
): CourseNextStep | null {
  return stepTo(course, path.find((lo) => !completed.has(lo)) ?? openChoice(course, branches));
}

/**
 * Where a person continues in a course with deep dives or choices (ADR 0559), for "My courses": as the progress
 * route has it, from the course as the person sees it.
 */
export async function nextStepIn(tx: Tx, courseId: string, userId: string): Promise<CourseNextStep | null> {
  const found = await catalog.getCourse(tx, courseId);
  const course = found && (await catalog.forPerson(tx, found, userId));
  if (!course) return null;
  const all = catalog.allLearningObjects(course).map((lo) => lo.id);
  const done = all.length
    ? await tx<{ id: string }[]>`
        select learning_object_id as id from lo_progress
        where user_id = ${userId} and status = 'completed' and learning_object_id in ${tx(all)}`
    : [];
  const completed = new Set(done.map((r) => r.id));
  const { chosen, branches } = await branchProgress(tx, course, userId, completed);
  const path = catalog.pathLearningObjects(course, chosen).map((lo) => lo.id);
  return nextOnPath(course, path, completed, branches);
}

/** A lesson as the next step: with its way and branch point when it is in one (ADR 0559). */
function stepTo(course: CourseDetail, learningObjectId: string | undefined): CourseNextStep | null {
  if (!learningObjectId) return null;
  for (const p of course.branchPoints ?? [])
    for (const w of p.ways)
      if (w.learningObjects.some((lo) => lo.id === learningObjectId))
        return { learningObjectId, wayId: w.id, branchPointId: p.id };
  return { learningObjectId };
}

/** The first lesson of a way not yet taken at the first choice that still needs one (ADR 0559). */
function openChoice(course: CourseDetail, branches: CourseBranchProgress[]): string | undefined {
  for (const p of course.branchPoints ?? []) {
    if (p.kind !== "choice") continue;
    const b = branches.find((x) => x.branchPointId === p.id);
    const taken = new Set([...(b?.chosenWayIds ?? []), ...(b?.completedWayIds ?? [])]);
    const need = Math.min(p.minCount ?? 1, p.ways.filter((w) => w.learningObjects.length).length);
    if (taken.size >= need) continue;
    const way = p.ways.find((w) => !taken.has(w.id) && w.learningObjects.length);
    if (way) return way.learningObjects[0]!.id;
  }
  return undefined;
}

/** A person's progress in a course, and their choices at its choice points (ADR 0559). */
export async function progressRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authed = { preHandler: [app.authenticate] };

  /**
   * A person's path through a course: what is done, where playback stopped, and what comes next. The percent
   * is of what counts for them (ADR 0559): the main path and the ways that count at each choice point, never
   * deep dives.
   */
  app.get("/v1/courses/:id/progress", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const progress = await withTenant(sql, { tenantId: user.tid }, async (tx): Promise<CourseProgress> => {
      const found = await catalog.getCourse(tx, id);
      const course = found && (await catalog.forPerson(tx, found, user.sub));
      if (!course || (!can(user, "teach") && !(await catalog.canAccess(tx, id, user.sub)))) throw notFound("course");
      const all = catalog.allLearningObjects(course).map((lo) => lo.id);
      const rows = all.length
        ? await tx<{ learningObjectId: string; status: string; positionMs: number }[]>`
            select learning_object_id, status, position_ms from lo_progress
            where user_id = ${user.sub} and learning_object_id in ${tx(all)}
          `
        : [];
      const completed = new Set(rows.filter((r) => r.status === "completed").map((r) => r.learningObjectId));
      const { chosen, branches } = await branchProgress(tx, course, user.sub, completed);
      const path = catalog.pathLearningObjects(course, chosen).map((lo) => lo.id);
      const [counted] = await tx<{ total: number; done: number }[]>`
        select count(*)::int as total, count(p.learning_object_id) filter (where p.status = 'completed')::int as done
        from course_counted_items(${id}, ${user.sub}) i(id)
        left join lo_progress p on p.learning_object_id = i.id and p.user_id = ${user.sub}
      `;
      return {
        courseId: id,
        completedLearningObjectIds: all.filter((lo) => completed.has(lo)),
        positions: Object.fromEntries(
          rows.filter((r) => r.positionMs > 0).map((r) => [r.learningObjectId, r.positionMs]),
        ),
        // The main path only, as before ADR 0559: an app that knows no ways still finds the lesson.
        nextLearningObjectId:
          course.modules.flatMap((m) => m.learningObjects.map((lo) => lo.id)).find((lo) => !completed.has(lo)) ?? null,
        percentComplete: counted?.total ? Math.round((counted.done / counted.total) * 100) : 0,
        ...(branches.length ? { branches } : {}),
        ...(course.branchPoints?.length ? { nextStep: nextOnPath(course, path, completed, branches) } : {}),
      };
    });
    return { progress };
  });

  /**
   * Choosing a way at a choice point, or giving the choice up (ADR 0559). A point takes as many choices as it
   * needs ways; to switch, give one up first. Lessons completed in a way given up stay completed.
   */
  app.put("/v1/courses/:id/ways/:wayId/choice", authed, async (req) => {
    const { id, wayId } = WayParams.parse(req.params);
    const body = parseBody(ChooseWayRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (!(await catalog.canAccess(tx, id, user.sub)) && !can(user, "teach")) throw notFound("course");
      const [point] = await tx<{ id: string; need: number }[]>`
        select b.id, least(coalesce(b.min_count, 1),
          (select count(*) from course_modules w where w.branch_point_id = b.id and branch_visible(w.id, ${user.sub})))::int as need
        from course_modules m join course_branch_points b on b.id = m.branch_point_id and b.kind = 'choice'
        where m.id = ${wayId} and m.course_id = ${id} and branch_visible(m.id, ${user.sub})
        for update of b
      `;
      if (!point) throw notFound("way");
      if (!body.chosen) {
        await tx`delete from course_branch_choices where user_id = ${user.sub} and module_id = ${wayId}`;
        return;
      }
      const [taken] = await tx<{ n: number }[]>`
        select count(*)::int as n from course_branch_choices c join course_modules w on w.id = c.module_id
        where c.user_id = ${user.sub} and w.branch_point_id = ${point.id} and c.module_id <> ${wayId}
      `;
      if (taken!.n >= point.need)
        throw new HttpError(409, "choice_full", "this choice already has as many ways as it needs: give one up first");
      await tx`
        insert into course_branch_choices (tenant_id, user_id, module_id) values (${user.tid}, ${user.sub}, ${wayId})
        on conflict (user_id, module_id) do nothing
      `;
    });
    return { ok: true };
  });
}
