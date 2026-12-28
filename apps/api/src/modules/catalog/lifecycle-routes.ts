// The routes to deactivate, reactivate, archive, restore and delete a course, and to show what removal means.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { topics, type CourseLifecycleResponse, type CourseRemoval, type CourseSummary } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { appendEvent } from "../../events/outbox.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import { trashInOrganisation } from "../../trash/trash.js";
import { recordTitles } from "../../trash/course-whole.js";
import { toSummary, type CourseRow } from "./repo.js";
import {
  blockersOf,
  editableCourse,
  refuseBlocked,
  removableBy,
  removalOf,
  type LifecycleCols,
  removerOf,
} from "./lifecycle.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

/**
 * Deactivating, archiving and deleting a course (ADR 0566). A trainer does all three for their own courses, the
 * organisation's administrators for every course of it (the owner's decision of 04.12.2026, lifecycle.ts
 * editableCourse); the studio and Manage → Courses first show `GET …/removal`. Every change is audited and announced
 * (`course.updated`), so open pages, the AI's index and the companion follow.
 *
 * - deactivate / reactivate: a pause. Out of the catalogue and offers, no new learners or assignments; those already
 *   in it keep learning (`course_access`, migration 0559). Only a published course can be paused.
 * - archive / unarchive: out of the studio's main list into its archive, closed to learners. Back to what it was
 *   (published or draft, still paused if it was). Not what a moderation decision archived (ADR 0332).
 * - delete: into the trash, restorable for 30 days (60 for the organisation's administrators), then deleted for good
 *   with everything it holds; records stay (trash/course-whole.ts).
 */
export async function courseLifecycleRoutes(app: FastifyInstance, { sql, hub }: { sql: Sql; hub: RealtimeHub }) {
  // Trainers for their own courses, administrators for all: each route asks editableCourse which one.
  const authoring = { preHandler: [app.authenticate, requirePermission("teach", "manageOrg")] };
  const IdParams = z.object({ id: z.uuid() });
  /** One change of state, in one transaction: lock and check, change, audit, announce. */
  async function change(
    req: FastifyRequest,
    action: string,
    step: (tx: Tx, c: CourseRow & LifecycleCols) => Promise<void>,
  ): Promise<CourseLifecycleResponse> {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: actor } = req.user;
    const course = await withTenant(sql, { tenantId }, async (tx) => {
      const c = await editableCourse(tx, id, removerOf(req));
      await step(tx, c);
      await audit(tx, { tenantId, actorId: actor, action, target: `course:${id}` });
      await appendEvent(tx, tenantId, "course.updated", { courseId: id }, `courses/${id}`);
      const [row] = await tx<CourseRow[]>`select * from courses where id = ${id}`;
      return row ? toSummary(row) : toSummary(c);
    });
    await hub
      .publish(topics.course(tenantId, id), { kind: "course.updated", courseId: id })
      .catch(ignorePublishFailure);
    return { course };
  }

  /** The archived courses this person may take back or delete, newest first. */
  app.get("/v1/courses/archived", authoring, async (req): Promise<{ courses: CourseSummary[] }> => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<CourseRow[]>`
        select * from courses where status = 'archived' and ${removableBy(tx, removerOf(req))}
        order by archived_at desc nulls last, updated_at desc`,
    );
    return { courses: rows.map(toSummary) };
  });

  /** Every course this person may deactivate, archive or delete (Manage → Courses for administrators), by title. */
  app.get("/v1/courses/removable", authoring, async (req): Promise<{ courses: CourseSummary[] }> => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<CourseRow[]>`select * from courses where ${removableBy(tx, removerOf(req))} order by lower(title), id`,
    );
    return { courses: rows.map(toSummary) };
  });

  /** What deleting it takes along, what stays, and what stops archiving or deleting it now. */
  app.get("/v1/courses/:id/removal", authoring, async (req): Promise<{ removal: CourseRemoval }> => {
    const { id } = IdParams.parse(req.params);
    const removal = await withTenant(sql, { tenantId: req.user.tid }, async (tx) =>
      removalOf(tx, await editableCourse(tx, id, removerOf(req))),
    );
    return { removal };
  });

  app.post("/v1/courses/:id/deactivate", authoring, (req) =>
    change(req, "course.deactivated", async (tx, c) => {
      if (c.status !== "published")
        throw new HttpError(409, "not_published", "only a published course can be deactivated");
      await tx`update courses set deactivated_at = coalesce(deactivated_at, now()), deactivated_by = coalesce(deactivated_by, ${req.user.sub}),
        updated_at = now() where id = ${c.id}`;
    }),
  );

  app.post("/v1/courses/:id/reactivate", authoring, (req) =>
    change(req, "course.reactivated", async (tx, c) => {
      await tx`update courses set deactivated_at = null, deactivated_by = null, updated_at = now() where id = ${c.id}`;
    }),
  );

  app.post("/v1/courses/:id/archive", authoring, (req) =>
    change(req, "course.archived", async (tx, c) => {
      if (c.status === "archived") throw new HttpError(409, "archived", "this course is archived already");
      refuseBlocked(await blockersOf(tx, c.id), "archive");
      await tx`update courses set status = 'archived', archived_at = now(), archive_reason = 'author', updated_at = now()
        where id = ${c.id}`;
    }),
  );

  app.post("/v1/courses/:id/unarchive", authoring, (req) =>
    change(req, "course.unarchived", async (tx, c) => {
      if (c.status !== "archived") throw new HttpError(409, "not_archived", "this course is not archived");
      // What a decision about a notice removed stays removed (ADR 0332).
      if (c.archiveReason !== "author")
        throw new HttpError(
          409,
          "archived_by_moderation",
          "a moderation decision removed this course: it stays archived",
        );
      await tx`update courses set status = case when published_at is null then 'draft' else 'published' end,
        archived_at = null, archive_reason = null, updated_at = now() where id = ${c.id}`;
    }),
  );

  app.delete("/v1/courses/:id", authoring, async (req, reply) => {
    await change(req, "course.trashed", async (tx, c) => {
      refuseBlocked(await blockersOf(tx, c.id), "delete");
      // A person's own course is theirs alone in the trash; the organisation's courses its administrators restore too.
      // Records name it while it is out of sight.
      await recordTitles(tx, c.id, c.title);
      const personal = !!c.ownerUserId;
      await trashInOrganisation(tx, {
        tenantId: req.user.tid,
        kind: "course",
        itemId: c.id,
        title: c.title,
        ownerUserId: c.ownerUserId ?? c.createdBy,
        deletedBy: req.user.sub,
        scope: personal ? "personal" : "organisation",
      });
    });
    return reply.status(204).send();
  });
}
