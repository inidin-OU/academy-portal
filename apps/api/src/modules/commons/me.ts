/** A person's courses on request: the factory orders they follow, and their own courses to open, share and keep. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  MemberCourseRequest,
  ownedCourseExports,
  StartCourseRequest,
  type OwnedCourseView,
  type MyKitOrderView,
} from "@academy/contracts";
import { checkMemberMonth, orgCourseSettings } from "../../commons/org-courses.js";
import { startKitOrder } from "../../kits/order.js";
import { cancelKitJob } from "../../kits/factory.js";
import { accountIdOf } from "../../auth/accounts.js";
import type { PlatformKms } from "../../crypto/kms.js";
import type { Sql } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import type { AiRouter } from "../../ai/resolver.js";
import type { CommonsStore } from "../../commons/store.js";
import type { ObjectStore } from "../../storage/store.js";
import {
  cardsTsv,
  fileStem,
  loadExportCourse,
  markdownArchive,
  quizzesPdf,
  scriptPdf,
  slidesPdf,
} from "../../commons/exports.js";
import { withTenant } from "../../db/client.js";
import * as catalog from "../catalog/repo.js";
import { courseStructure } from "../../interop/cmi5.js";
import { zip } from "../../interop/zip.js";
import type { Config } from "../../config.js";

const IdParams = z.object({ id: z.uuid() });

/** The services a person's course routes use. */
interface CommonsMeDeps {
  sql: Sql;
  store: CommonsStore;
  files: ObjectStore;
  router: AiRouter;
  kms: PlatformKms;
  config: Config;
}

/** What a person's course route groups share, built once per registration. */
function commonsMeContext(app: FastifyInstance, deps: CommonsMeDeps) {
  const { sql } = deps;
  const authed = { preHandler: [app.authenticateAccount] };
  /** Who asks: their platform account (Pro runs), and their membership when signed in at an organisation (its runs). */
  const ownerOf = async (req: FastifyRequest): Promise<Owner> => {
    const accountId = await accountIdOf(sql, req.user);
    const member =
      req.user.kind !== "account" && req.user.tid ? { tenantId: req.user.tid, userId: req.user.sub } : null;
    if (!accountId && !member) throw forbidden();
    return { accountId, member };
  };
  /**
   * Their courses: their account's (Pro), and those they ordered in the organisation they are signed in
   * at, also once shared. An organisation's course downloads only as it allows (ADR 0161).
   */
  const ownedRows = (o: Owner, id?: string) => sql<
    {
      id: string;
      title: string;
      summary: string;
      tenantId: string;
      createdBy: string | null;
      createdAt: Date;
      revisedAt: Date | null;
      lessons: number;
      organisation: boolean;
      shared: boolean;
      downloadable: boolean;
    }[]
  >`
    select c.id, c.title, c.summary, c.tenant_id, c.created_by, c.created_at,
      null::timestamptz as revised_at,
      (select count(*)::int from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = c.id and lo.type = 'reading' and lo.trashed_at is null) as lessons,
      c.owner_account_id is null as organisation,
      c.owner_account_id is null and c.owner_user_id is null as shared,
      c.owner_account_id is not null or coalesce(c.downloads, s.downloads, false) as downloadable
    from courses c left join org_course_settings s on s.tenant_id = c.tenant_id
    where (${o.accountId ? sql`c.owner_account_id = ${o.accountId}` : sql`false`}
      or ${o.member ? sql`(c.tenant_id = ${o.member.tenantId} and (c.owner_user_id = ${o.member.userId} or c.id in (select j.course_id from kit_jobs j where j.kind = 'order' and j.owner_user_id = ${o.member.userId} and j.course_id is not null)))` : sql`false`})
      ${id ? sql`and c.id = ${id}` : sql``}
    order by c.created_at desc limit 100
  `;
  return { deps, authed, ownerOf, ownedRows, sql };
}

type CommonsMeContext = ReturnType<typeof commonsMeContext>;

/** Courses a person has the course factory make for them (ADR 0251), and whether they may order one. */
function registerMyKitOrderRoutes(app: FastifyInstance, shared: CommonsMeContext): void {
  const { deps, authed, ownerOf, sql } = shared;
  // ── Courses a person has made for them by the course factory (ADR 0251) ──

  const kitOrders = async (o: Owner, id?: string): Promise<MyKitOrderView[]> => {
    const rows = await sql<
      {
        id: string;
        title: string | null;
        status: MyKitOrderView["status"];
        stage: string | null;
        courseId: string | null;
        error: string | null;
        createdAt: Date;
      }[]
    >`
      select j.id, j.state->'order'->>'title' as title, j.status, j.stage, j.course_id, j.error, j.created_at
      from kit_jobs j join kit_topics t on t.id = j.topic_id
      where j.kind = 'order' and ${id ? sql`j.id = ${id}` : sql`true`}
        and (${o.accountId ? sql`j.owner_account_id = ${o.accountId}` : sql`false`} or ${o.member ? sql`(t.tenant_id = ${o.member.tenantId} and j.owner_user_id = ${o.member.userId})` : sql`false`})
      order by j.created_at desc limit 50
    `;
    return rows.map((r) => ({
      id: r.id,
      title: r.title ?? "",
      status: r.status,
      step: r.stage === "design" || r.stage === "compose" ? r.stage : r.stage === "writing" ? "blocks" : null,
      courseId: r.courseId,
      error: r.status === "failed" ? r.error : null,
      createdAt: r.createdAt.toISOString(),
    }));
  };

  app.get("/v1/me/kit-orders", authed, async (req): Promise<{ orders: MyKitOrderView[] }> => ({
    orders: await kitOrders(await ownerOf(req)),
  }));

  /**
   * A person of an organisation has a course made for themselves (ADR 0161, 0251), if it allows: the
   * course factory takes the organisation's topic for it or creates one, on its AI within its budget
   * for one course, and gives the course to the person.
   */
  app.post("/v1/me/kit-orders", authed, async (req, reply) => {
    const o = await ownerOf(req);
    if (!o.member)
      throw new HttpError(
        403,
        "no_organisation",
        "courses on request are ordered at an organisation (Pro: through the companion)",
      );
    const settings = await orgCourseSettings(sql, o.member.tenantId);
    if (!settings.requests)
      throw new HttpError(403, "requests_off", "the organisation doesn't offer courses on request");
    const body = parseBody(MemberCourseRequest, req.body);
    await checkMemberMonth(sql, settings, o.member.tenantId, o.member.userId);
    const request = StartCourseRequest.parse({
      ...body,
      approveObjectives: false,
      costCap: settings.costCap,
      hardCap: settings.hardCap > settings.costCap ? settings.hardCap : undefined,
    });
    const id = await startKitOrder(sql, deps.kms, {
      request,
      owner: { tenantId: o.member.tenantId, userId: o.member.userId },
    });
    return reply.code(201).send({ order: (await kitOrders(o, id))[0] });
  });

  app.post("/v1/me/kit-orders/:id/cancel", authed, async (req): Promise<{ order: MyKitOrderView }> => {
    const { id } = IdParams.parse(req.params);
    const o = await ownerOf(req);
    const [mine] = await kitOrders(o, id);
    if (!mine) throw notFound("course order");
    if (!["queued", "running", "waiting"].includes(mine.status))
      throw new HttpError(409, "run_finished", "the order has ended already");
    await cancelKitJob(sql, id);
    return { order: (await kitOrders(o, id))[0]! };
  });

  /** Whether the person may order a course at the organisation they are signed in at. */
  app.get("/v1/me/course-requests", authed, async (req): Promise<{ available: boolean }> => {
    const o = await ownerOf(req);
    return { available: o.member ? (await orgCourseSettings(sql, o.member.tenantId)).requests : false };
  });
}

/** The person's own courses (ADR 0159): listing them and sharing one with trainers. */
function registerOwnedCourseRoutes(app: FastifyInstance, shared: CommonsMeContext): void {
  const { authed, ownerOf, ownedRows, sql } = shared;
  // ── The person's courses, to open and to keep (ADR 0159) ──

  app.get("/v1/me/owned-courses", authed, async (req): Promise<{ courses: OwnedCourseView[] }> => {
    const rows = await ownedRows(await ownerOf(req));
    return {
      courses: rows.map((r) => ({
        id: r.id,
        title: r.title,
        summary: r.summary,
        createdAt: r.createdAt.toISOString(),
        revisedAt: r.revisedAt?.toISOString() ?? null,
        lessons: r.lessons,
        organisation: r.organisation,
        shared: r.shared,
        downloadable: r.downloadable,
      })),
    };
  });

  /** "Share with trainers": the person's course becomes an ordinary course of the organisation (ADR 0161); they stay enrolled. */
  app.post("/v1/me/owned-courses/:id/share", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const o = await ownerOf(req);
    const [course] = await ownedRows(o, id);
    if (!course?.organisation || !o.member) throw notFound("course");
    await sql`update courses set owner_user_id = null, updated_at = now() where id = ${id} and owner_user_id = ${o.member.userId}`;
    return { shared: true };
  });
}

/** A download of the person's course, theirs to keep. */
function registerOwnedCourseExportRoutes(app: FastifyInstance, shared: CommonsMeContext): void {
  const { deps, authed, ownerOf, ownedRows, sql } = shared;
  /** A download of the person's course: theirs to keep, also after Pro ends (concept 4.1); an organisation's as it allows. */
  app.get("/v1/me/owned-courses/:id/export/:format", authed, async (req, reply) => {
    const { id, format } = z.object({ id: z.uuid(), format: z.enum(ownedCourseExports) }).parse(req.params);
    const [owned] = await ownedRows(await ownerOf(req), id);
    if (!owned) throw notFound("course");
    if (!owned.downloadable)
      throw new HttpError(403, "downloads_off", "the organisation doesn't allow downloading this course");
    const course = await loadExportCourse(sql, id);
    if (!course) throw notFound("course");
    const stem = fileStem(course.title);
    const send = (data: Uint8Array | Buffer | string, type: string, name: string) =>
      reply
        .header("content-type", type)
        .header("content-disposition", `attachment; filename="${name}"`)
        .send(typeof data === "string" ? data : Buffer.from(data));
    switch (format) {
      case "script.pdf":
        // With the course's own lesson pictures (ADR 0562).
        return send(await scriptPdf(course, deps.files), "application/pdf", `${stem}.pdf`);
      case "slides.pdf":
        return send(await slidesPdf(course), "application/pdf", `${stem}-slides.pdf`);
      case "quizzes.pdf":
        return send(await quizzesPdf(course, false), "application/pdf", `${stem}-quizzes.pdf`);
      case "solutions.pdf":
        return send(await quizzesPdf(course, true), "application/pdf", `${stem}-solutions.pdf`);
      case "cards.tsv":
        return send(cardsTsv(course), "text/tab-separated-values; charset=utf-8", `${stem}-anki.txt`);
      case "archive.zip":
        return send(markdownArchive(course), "application/zip", `${stem}-markdown.zip`);
      case "cmi5.zip": {
        // A cmi5 package for any other LMS, as trainers export one (its launches come back to the course).
        const detail = await withTenant(sql, { tenantId: owned.tenantId }, async (tx) => {
          const c = await catalog.getCourse(tx, id);
          if (!c) throw notFound("course");
          const [pkg] = await tx<
            { id: string }[]
          >`insert into cmi5_packages (tenant_id, course_id, created_by) values (${owned.tenantId}, ${id}, ${owned.createdBy}) returning id`;
          return { c, pkg: pkg! };
        });
        return send(
          zip([
            {
              name: "cmi5.xml",
              data: courseStructure(detail.c, { apiUrl: deps.config.cell.apiUrl, packageId: detail.pkg.id }),
            },
          ]),
          "application/zip",
          `${stem}-cmi5.zip`,
        );
      }
    }
  });
}

/**
 * A person's courses on request (ADR 0147, 0161, 0251): the course factory's orders they follow and
 * cancel, ordering one at their organisation, and their own courses to open, share and keep. Only the
 * person reaches theirs.
 */
export async function commonsMeRoutes(app: FastifyInstance, deps: CommonsMeDeps) {
  const shared = commonsMeContext(app, deps);
  registerMyKitOrderRoutes(app, shared);
  registerOwnedCourseRoutes(app, shared);
  registerOwnedCourseExportRoutes(app, shared);
}

interface Owner {
  accountId: string | null;
  member: { tenantId: string; userId: string } | null;
}
