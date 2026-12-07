/** The organisation's own management of its course offers: list, create and publish or archive (manageFinance). */
import { CreateCourseOffer, SetCourseOfferStatus, type CourseOfferSnapshot } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { offerView, offeredCoursesAvailable, purchaseViews, sellingProvider, type OfferRow } from "../offers.js";
import { linkMollieInvoices } from "../offers-mollie.js";
import { Id, actor, orgRef, type OfferRoutesContext } from "./shared.js";

/** Registers the admin routes of course offers, each behind finance management. */
export function registerOfferAdminRoutes(ctx: OfferRoutesContext) {
  const { app, deps, sql, admins } = ctx;
  app.get("/v1/admin/course-offers", admins, async (req) =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await actor(tx, req, true);
      const offers = await tx<OfferRow[]>`select * from course_offers order by created_at desc limit 500`;
      const courses = await tx<
        { id: string; title: string }[]
      >`select id,title from courses where status = 'published' and listed_publicly and deactivated_at is null and kind = 'course' order by title`;
      return {
        offers: offers.map(offerView),
        courses,
        purchases: await linkMollieInvoices(deps, await purchaseViews(tx, await orgRef(tx))),
      };
    }),
  );
  app.post("/v1/admin/course-offers", admins, async (req, reply) => {
    const body = parseBody(CreateCourseOffer, req.body);
    const offer = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await actor(tx, req, true);
      const courses = await tx<
        { id: string; title: string }[]
      >`select id,title from courses where id in ${tx(body.courseIds)}
        and status = 'published' and listed_publicly and deactivated_at is null and kind = 'course' order by title for share`;
      if (courses.length !== body.courseIds.length)
        throw new HttpError(400, "offer_courses_unavailable", "choose published public courses of this organisation");
      const { courseIds: _ids, ...details } = body;
      const snapshot: CourseOfferSnapshot = { ...details, courses };
      const [r] = await tx<OfferRow[]>`insert into course_offers (tenant_id,snapshot,created_by)
        values (${req.user.tid},${tx.json(snapshot as unknown as Record<string, never>)},${req.user.sub}) returning *`;
      for (const course of courses)
        await tx`insert into course_offer_courses (tenant_id,offer_id,course_id) values (${req.user.tid},${r!.id},${course.id})`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "course_offer.created",
        target: `course-offer:${r!.id}`,
        details: {
          courseIds: body.courseIds,
          interval: body.interval,
          amountCents: body.amountCents,
          currency: body.currency,
        },
      });
      return offerView(r!);
    });
    return reply.code(201).send({ offer });
  });
  app.put("/v1/admin/course-offers/:id/status", admins, async (req) => {
    const { id } = Id.parse(req.params),
      { status } = parseBody(SetCourseOfferStatus, req.body);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await actor(tx, req, true);
      const [offer] = await tx<OfferRow[]>`select * from course_offers where id = ${id} for update`;
      if (!offer) throw notFound("offer");
      if (status === "published") {
        await sellingProvider(tx, req.user.tid, deps, offer.snapshot.interval);
        if (!(await offeredCoursesAvailable(tx, id))[0])
          throw new HttpError(409, "offer_courses_unavailable", "a course is no longer publicly available");
      }
      await tx`update course_offers set status = ${status} where id = ${id}`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "course_offer.status_changed",
        target: `course-offer:${id}`,
        details: { status },
      });
      return { offer: offerView({ ...offer, status }) };
    });
  });
}
