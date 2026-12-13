/**
 * Course designs (ADR 0590): which design a course shows — the organisation's when it set one for all courses, else
 * the copy the course took of its own choice, else the organisation's default, else the Academy's — and the routes
 * that choose a course's design and the organisation's default for courses.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  academyDesign,
  DEFAULT_SLIDE_DESIGN,
  isAcademyDesign,
  pageOf,
  SetCourseDesignRequest,
  SetOrganisationCourseDesignRequest,
  SlideDesign,
  withPage,
  type CourseDesignView,
  type OrganisationCourseDesign,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { ownDesigns } from "./designs.js";

const IdParams = z.object({ id: z.uuid() });

/** A design by its id among the Academy's and the organisation's own, with its page part; null when none has it. */
function finder(own: SlideDesign[]) {
  return (id: string | null): SlideDesign | null => {
    if (!id) return null;
    const d = isAcademyDesign(id) ? academyDesign(id) : own.find((o) => o.id === id);
    return d ? withPage(d) : null;
  };
}

/** The design a course shows and where it comes from; undefined when the course is not there. */
export async function courseDesignOf(tx: Tx, courseId: string): Promise<CourseDesignView | undefined> {
  const view = await chosenDesign(tx, courseId);
  // The lesson pages' look, worked out for clients that draw lessons themselves (ADR 0600).
  return view && { ...view, page: pageOf(view.design) };
}

/** The design a course shows and where it comes from, without its worked-out page look. */
async function chosenDesign(tx: Tx, courseId: string): Promise<Omit<CourseDesignView, "page"> | undefined> {
  const [row] = await tx<
    { designId: string | null; design: unknown; courseDesign: string | null; courseDesignLocked: boolean }[]
  >`
    select c.design_id, c.design, t.course_design, t.course_design_locked
    from courses c join tenants t on t.id = c.tenant_id where c.id = ${courseId}`;
  if (!row) return undefined;
  const find = finder(await ownDesigns(tx));
  const organisation = find(row.courseDesign);
  const locked = row.courseDesignLocked && !!organisation;
  if (organisation && locked) return { design: organisation, from: "organisation", choice: row.designId, locked };
  const copy = row.designId ? SlideDesign.safeParse(row.design) : null;
  if (copy?.success) {
    const design = withPage(copy.data);
    const current = find(row.designId);
    const stale = !!current && JSON.stringify(current) !== JSON.stringify(design);
    return { design, from: "course", choice: row.designId, locked: false, stale };
  }
  if (organisation) return { design: organisation, from: "organisation", choice: null, locked: false };
  return { design: withPage(academyDesign(DEFAULT_SLIDE_DESIGN)), from: "academy", choice: null, locked: false };
}

/** The organisation's course design setting. */
async function organisationSetting(tx: Tx, tenantId: string): Promise<OrganisationCourseDesign> {
  const [row] = await tx<{ courseDesign: string | null; courseDesignLocked: boolean }[]>`
    select course_design, course_design_locked from tenants where id = ${tenantId}`;
  return { design: row?.courseDesign ?? null, locked: row?.courseDesignLocked ?? false };
}

/**
 * The routes: trainers choose a course's design (a copy is kept with the course; choosing the same design again
 * takes its newest state), administrators the organisation's default and whether every course must use it.
 */
export async function courseDesignRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };

  app.get("/v1/courses/:id/design", authoring, async (req): Promise<{ design: CourseDesignView }> => {
    const { id } = IdParams.parse(req.params);
    const design = await withTenant(sql, { tenantId: req.user.tid }, (tx) => courseDesignOf(tx, id));
    if (!design) throw notFound("course");
    return { design };
  });

  app.put("/v1/courses/:id/design", authoring, async (req): Promise<{ design: CourseDesignView }> => {
    const { id } = IdParams.parse(req.params);
    const { design: choice } = parseBody(SetCourseDesignRequest, req.body);
    const user = req.user;
    const design = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [course] = await tx<{ ownerUserId: string | null }[]>`select owner_user_id from courses where id = ${id}`;
      // A person's own course made on request is theirs alone (ADR 0161).
      if (!course || (course.ownerUserId && course.ownerUserId !== user.sub)) throw notFound("course");
      const chosen = finder(await ownDesigns(tx))(choice);
      if (choice && !chosen) throw new HttpError(400, "invalid", "unknown design");
      await tx`
        update courses set design_id = ${choice}, design = ${chosen ? tx.json(chosen as never) : null}, updated_at = now()
        where id = ${id}`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "course.design_set",
        target: `course:${id}`,
        details: { design: choice },
      });
      const shown = await courseDesignOf(tx, id);
      if (!shown) throw notFound("course");
      return shown;
    });
    return { design };
  });

  app.get("/v1/organisation/course-design", authoring, async (req): Promise<OrganisationCourseDesign> =>
    withTenant(sql, { tenantId: req.user.tid }, (tx) => organisationSetting(tx, req.user.tid)),
  );

  app.put("/v1/organisation/course-design", admins, async (req): Promise<OrganisationCourseDesign> => {
    const body = parseBody(SetOrganisationCourseDesignRequest, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (body.design && !finder(await ownDesigns(tx))(body.design))
        throw new HttpError(400, "invalid", "unknown design");
      await tx`
        update tenants set course_design = ${body.design}, course_design_locked = ${body.design ? body.locked : false}
        where id = ${user.tid}`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "course_design.default_set",
        details: { design: body.design, locked: body.design ? body.locked : false },
      });
      return organisationSetting(tx, user.tid);
    });
  });
}
