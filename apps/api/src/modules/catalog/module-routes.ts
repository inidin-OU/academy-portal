import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import {
  ConvertModuleRequest,
  CreateBranchPointRequest,
  CreateModuleRequest,
  CreateWayRequest,
  UpdateBranchPointRequest,
  UpdateModuleRequest,
  type ConvertModuleResult,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { requirePermission } from "../../auth/plugin.js";
import * as repo from "./repo.js";
import { linkRoutes, linkWay } from "./link-routes.js";
import { classBranchRoutes } from "./class-branch-routes.js";
import type { ObjectStore } from "../../storage/store.js";

const IdParams = z.object({ id: z.uuid() });

const changed = (tx: Tx, tenantId: string, courseId: string) =>
  appendEvent(tx, tenantId, "course.updated", { courseId }, `courses/${courseId}`);

interface PointRow {
  id: string;
  courseId: string;
  kind: "deepening" | "choice";
  anchorModuleId: string;
  anchorLearningObjectId: string | null;
}

async function pointOf(tx: Tx, id: string): Promise<PointRow> {
  const [p] = await tx<PointRow[]>`
    select id, course_id, kind, anchor_module_id, anchor_learning_object_id from course_branch_points where id = ${id}`;
  if (!p) throw notFound("branch point");
  return p;
}

/** Whose completion of a course a change makes or takes away: run it, compare, and keep it only when meant. */
async function measured(tx: Tx, courseId: string, dryRun: boolean, change: () => Promise<void>) {
  const people = await tx<{ userId: string; done: boolean }[]>`
    select distinct p.user_id, course_completed_at(${courseId}, p.user_id) is not null as done
    from lo_progress p join learning_objects lo on lo.id = p.learning_object_id
    join course_modules m on m.id = lo.module_id where m.course_id = ${courseId}`;
  const result: ConvertModuleResult = {
    applied: !dryRun,
    learnersWithProgress: people.length,
    completionGained: 0,
    completionLost: 0,
  };
  const DRY = new Error("dry run");
  try {
    await tx.savepoint(async (sp) => {
      await change();
      for (const p of people) {
        const [now] = await sp<
          { done: boolean }[]
        >`select course_completed_at(${courseId}, ${p.userId}) is not null as done`;
        if (now!.done && !p.done) result.completionGained++;
        if (!now!.done && p.done) result.completionLost++;
      }
      if (dryRun) throw DRY;
    });
  } catch (e) {
    if (e !== DRY) throw e;
  }
  return result;
}

/**
 * Modules of a course and the branches off its main path (ADR 0559): a deep dive (one way, never counts) or a
 * choice (two ways or more, k of them count). A way is a module with its own lessons; its lessons are added like
 * any module's (`POST /v1/modules/:id/learning-objects`).
 */
export async function moduleRoutes(app: FastifyInstance, { sql, store }: { sql: Sql; store: ObjectStore }) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  await branchPointRoutes(app, sql, authoring);
  await linkRoutes(app, { sql, store, authoring, measured });
  await classBranchRoutes(app, { sql, authoring });

  app.post("/v1/courses/:id/modules", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateModuleRequest, req.body);
    const tenantId = req.user.tid;
    const module = await withTenant(sql, { tenantId }, async (tx) => {
      if (!(await repo.getCourse(tx, id))) throw notFound("course");
      const m = await repo.addModule(tx, { tenantId, courseId: id, title: body.title });
      await changed(tx, tenantId, id);
      return m;
    });
    return reply.status(201).send({ module });
  });

  app.patch("/v1/modules/:id", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateModuleRequest, req.body);
    const tenantId = req.user.tid;
    const module = await withTenant(sql, { tenantId }, async (tx) => {
      const [way] = await tx<
        { branchPointId: string | null }[]
      >`select branch_point_id from course_modules where id = ${id}`;
      if (!way) throw notFound("module");
      if ((body.teaser !== undefined || body.recommended !== undefined) && !way.branchPointId)
        throw new HttpError(400, "not_a_way", "only a way of a deep dive or choice has an invitation");
      if (body.teaser !== undefined || body.recommended !== undefined)
        await tx`update course_modules set teaser = coalesce(${body.teaser ?? null}, teaser),
          recommended = coalesce(${body.recommended ?? null}::boolean, recommended) where id = ${id}`;
      const [row] = await tx<{ title: string }[]>`select title from course_modules where id = ${id}`;
      const m = (await repo.renameModule(tx, id, body.title ?? row!.title))!;
      await changed(tx, tenantId, m.courseId);
      return m;
    });
    return { module };
  });

  app.delete("/v1/modules/:id", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    await withTenant(sql, { tenantId }, async (tx) => {
      const [way] = await tx<{ branchPointId: string | null }[]>`
        select branch_point_id from course_modules where id = ${id}`;
      const deleted = await repo.deleteModule(tx, id, req.user.sub);
      if (!deleted) throw notFound("module");
      if (way?.branchPointId) await requireChoiceKeepsWays(tx, way.branchPointId);
      await changed(tx, tenantId, deleted.courseId);
    });
    return reply.status(204).send();
  });

  /**
   * A module of the main path becomes a deep dive, or a way goes onto the main path after its point's module.
   * Answers whose completion changes; `dryRun` changes nothing.
   */
  app.post("/v1/modules/:id/convert", authoring, async (req): Promise<ConvertModuleResult> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(ConvertModuleRequest, req.body);
    const tenantId = req.user.tid;
    return withTenant(sql, { tenantId }, async (tx) => {
      const [m] = await tx<{ courseId: string; branchPointId: string | null }[]>`
        select course_id, branch_point_id from course_modules where id = ${id}`;
      if (!m) throw notFound("module");
      const result = await measured(tx, m.courseId, body.dryRun, async () => {
        if (body.to === "main") await toMain(tx, m.courseId, id, m.branchPointId);
        else await toDeepening(tx, { tenantId, courseId: m.courseId, id, branchPointId: m.branchPointId }, body);
      });
      if (!body.dryRun) await changed(tx, tenantId, m.courseId);
      return result;
    });
  });
}

/**
 * A choice may not ask for more ways than a class has switched on (ADR 0559, per class): 409 `choice_needs_ways`,
 * so a class's requirement never rises past what it can do.
 */
async function requireClassesKeepWays(tx: Tx, pointId: string, minCount: number) {
  const [short] = await tx`
    select 1 from class_branch_settings s join course_modules w on w.id = s.module_id
    where w.branch_point_id = ${pointId} and not s.enabled
    group by s.class_id
    having (select count(*) from course_modules x where x.branch_point_id = ${pointId}) - count(*) < ${minCount}
    limit 1`;
  if (short)
    throw new HttpError(
      409,
      "choice_needs_ways",
      "a class has fewer ways of this choice switched on than it would ask for",
    );
}

async function toMain(tx: Tx, courseId: string, id: string, branchPointId: string | null) {
  if (!branchPointId) throw new HttpError(409, "already_main_path", "this module is on the main path already");
  const [linked] = await tx`select 1 from course_modules where id = ${id} and linked_course_id is not null`;
  if (linked) throw new HttpError(409, "way_is_linked", "a way that shows another course stays a way");
  const p = await pointOf(tx, branchPointId);
  await repo.setWay(tx, id, { branchPointId: null });
  await repo.placeModuleAfter(tx, courseId, id, p.anchorModuleId);
  await requireChoiceKeepsWays(tx, branchPointId);
}

/**
 * After a way left a choice (deleted, or moved onto the main path): the choice still has as many ways as it asks
 * for, in all and for every class (ADR 0559) – the number never drops unseen. The point is locked first, so two
 * such changes at once are checked one after the other.
 */
async function requireChoiceKeepsWays(tx: Tx, pointId: string) {
  const [p] = await tx<{ kind: string; minCount: number | null }[]>`
    select kind, min_count from course_branch_points where id = ${pointId} for update`;
  if (p?.kind !== "choice") return;
  const need = p.minCount ?? 1;
  const [count] = await tx<{ ways: number }[]>`
    select count(*)::int as ways from course_modules where branch_point_id = ${pointId}`;
  const ways = count?.ways ?? 0;
  if (ways < need)
    throw new HttpError(
      409,
      "choice_needs_ways",
      "this choice would have fewer ways than it asks for: lower its number first, or delete the whole choice",
    );
  await requireClassesKeepWays(tx, pointId, need);
}

async function toDeepening(
  tx: Tx,
  {
    tenantId,
    courseId,
    id,
    branchPointId,
  }: { tenantId: string; courseId: string; id: string; branchPointId: string | null },
  body: { anchorModuleId: string; anchorLearningObjectId: string | null },
) {
  if (branchPointId) throw new HttpError(409, "already_a_way", "this module is a way of a deep dive or choice already");
  if (body.anchorModuleId === id) throw new HttpError(400, "anchor_is_itself", "a module cannot branch off itself");
  const [hangs] = await tx`select 1 from course_branch_points where anchor_module_id = ${id} limit 1`;
  if (hangs)
    throw new HttpError(409, "module_has_branches", "deep dives or choices branch off this module: move them first");
  const anchor = { moduleId: body.anchorModuleId, learningObjectId: body.anchorLearningObjectId };
  await repo.requireAnchor(tx, courseId, anchor);
  const pointId = await repo.addBranchPoint(tx, {
    tenantId,
    courseId,
    kind: "deepening",
    anchorModuleId: anchor.moduleId,
    anchorLearningObjectId: anchor.learningObjectId,
  });
  await repo.setWay(tx, id, { branchPointId: pointId });
}

/** Deep dives and choices off a course's main path, and the ways of a choice (ADR 0559). */
async function branchPointRoutes(app: FastifyInstance, sql: Sql, authoring: { preHandler: preHandlerHookHandler[] }) {
  app.post("/v1/courses/:id/branch-points", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateBranchPointRequest, req.body);
    const tenantId = req.user.tid;
    const branchPointId = await withTenant(sql, { tenantId }, async (tx) => {
      if (!(await repo.getCourse(tx, id))) throw notFound("course");
      const anchor = { moduleId: body.anchorModuleId, learningObjectId: body.anchorLearningObjectId };
      await repo.requireAnchor(tx, id, anchor);
      const pointId = await repo.addBranchPoint(tx, {
        tenantId,
        courseId: id,
        kind: body.kind,
        anchorModuleId: anchor.moduleId,
        anchorLearningObjectId: anchor.learningObjectId,
        title: body.title,
        minCount: body.minCount,
      });
      for (const w of body.ways) {
        const m = await repo.addModule(tx, { tenantId, courseId: id, title: w.title });
        await repo.setWay(tx, m.id, { branchPointId: pointId, teaser: w.teaser, recommended: w.recommended });
        if (w.linkedCourseId) await linkWay(tx, m.id, w.linkedCourseId);
      }
      await changed(tx, tenantId, id);
      return pointId;
    });
    return reply.status(201).send({ branchPointId });
  });

  app.patch("/v1/branch-points/:id", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateBranchPointRequest, req.body);
    const tenantId = req.user.tid;
    await withTenant(sql, { tenantId }, async (tx) => {
      const p = await pointOf(tx, id);
      if (body.minCount !== undefined && p.kind !== "choice" && body.minCount !== null)
        throw new HttpError(400, "not_a_choice", "only a choice asks for a number of ways");
      const moduleId = body.anchorModuleId ?? p.anchorModuleId;
      const learningObjectId =
        body.anchorLearningObjectId !== undefined
          ? body.anchorLearningObjectId
          : body.anchorModuleId
            ? null
            : p.anchorLearningObjectId;
      await repo.requireAnchor(tx, p.courseId, { moduleId, learningObjectId });
      await tx`
        update course_branch_points set anchor_module_id = ${moduleId}, anchor_learning_object_id = ${learningObjectId},
          title = coalesce(${body.title ?? null}, title),
          min_count = case when ${body.minCount !== undefined} then ${body.minCount ?? null}::int else min_count end,
          proposed = case when ${body.proposed === false} then false else proposed end
        where id = ${id}`;
      if (body.minCount) await requireClassesKeepWays(tx, id, body.minCount);
      await changed(tx, tenantId, p.courseId);
    });
    return { ok: true };
  });

  /** A deep dive or choice goes: each of its ways goes to the trash, from where it comes back on its own. */
  app.delete("/v1/branch-points/:id", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    await withTenant(sql, { tenantId }, async (tx) => {
      const p = await pointOf(tx, id);
      const ways = await tx<{ id: string }[]>`select id from course_modules where branch_point_id = ${id}`;
      for (const w of ways) await repo.deleteModule(tx, w.id, req.user.sub);
      await changed(tx, tenantId, p.courseId);
    });
    return reply.status(204).send();
  });

  app.post("/v1/branch-points/:id/ways", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateWayRequest, req.body);
    const tenantId = req.user.tid;
    const module = await withTenant(sql, { tenantId }, async (tx) => {
      const p = await pointOf(tx, id);
      if (p.kind !== "choice")
        throw new HttpError(409, "deepening_has_way", "a deep dive has one way: add lessons to it");
      const m = await repo.addModule(tx, { tenantId, courseId: p.courseId, title: body.title });
      await repo.setWay(tx, m.id, { branchPointId: id, teaser: body.teaser, recommended: body.recommended });
      if (body.linkedCourseId) await linkWay(tx, m.id, body.linkedCourseId);
      await changed(tx, tenantId, p.courseId);
      return m;
    });
    return reply.status(201).send({ module });
  });
}
