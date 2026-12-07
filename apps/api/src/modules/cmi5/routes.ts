/** cmi5 routes: course exports as cmi5 packages, the LMS launch of an assignable unit, and leaving it. */
import { createHash } from "node:crypto";
import { linkedLaunch, type LinkDeps } from "../lms-guests/links.js";
import type { Redis } from "ioredis";
import { launchTicket } from "../../auth/launch-ticket.js";
import { guestDone, guestLaunched } from "../../compliance/lms-guest-erasure.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { requirePermission, type Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import type { PlatformKms } from "../../crypto/kms.js";
import { Cmi5Lms, cmi5Statement, courseStructure, type LaunchContext, type LaunchData } from "../../interop/cmi5.js";
import { zip } from "../../interop/zip.js";
import { webReturnUrl } from "../../interop/return-url.js";
import * as catalog from "../catalog/repo.js";
import { duration, type SessionRow } from "./completion.js";

const IdParams = z.object({ id: z.uuid() });
const LaunchQuery = z.object({
  pkg: z.uuid(),
  au: z.uuid(),
  endpoint: z.url(),
  fetch: z.url(),
  registration: z.string().min(1).max(100),
  activityId: z.string().min(1).max(500),
  actor: z.string().min(2).max(2000),
});
const Actor = z.object({
  objectType: z.literal("Agent").optional(),
  name: z.string().max(200).optional(),
  account: z.object({ homePage: z.string().min(1).max(500), name: z.string().min(1).max(500) }),
});

/** The package a launch names, with the LMS it is bound to. */
interface PackageRow {
  id: string;
  tenantId: string;
  courseId: string;
  revokedAt: Date | null;
  lmsFetchOrigin: string | null;
  lmsEndpointOrigin: string | null;
}

/** The origins of the LMS a launch comes from. */
interface LmsOrigins {
  fetch: string;
  endpoint: string;
}

/** Whether a package bound to one LMS is launched from another. */
const otherLms = (bound: { lmsFetchOrigin: string | null; lmsEndpointOrigin: string | null }, origins: LmsOrigins) =>
  bound.lmsFetchOrigin !== null &&
  (bound.lmsFetchOrigin !== origins.fetch || bound.lmsEndpointOrigin !== origins.endpoint);

const refuseOtherLms = () =>
  new HttpError(
    403,
    "cmi5_other_lms",
    "this course export belongs to another LMS; export the course again for this one",
  );

/** The first launch that worked binds the package; of two at once, the later one must match the first. */
async function bindPackage(sql: Sql, pkg: PackageRow, origins: LmsOrigins) {
  if (pkg.lmsFetchOrigin === null) {
    const [bound] = await sql<{ lmsFetchOrigin: string | null; lmsEndpointOrigin: string | null }[]>`
      update cmi5_packages set
        lms_endpoint_origin = case when lms_fetch_origin is null then ${origins.endpoint} else lms_endpoint_origin end,
        lms_fetch_origin = coalesce(lms_fetch_origin, ${origins.fetch}),
        lms_bound_at = coalesce(lms_bound_at, now())
      where id = ${pkg.id}
      returning lms_fetch_origin, lms_endpoint_origin
    `;
    if (!bound || otherLms(bound, origins)) throw refuseOtherLms();
  }
}

/** The LMS learner's own learner account: found by the actor, or made on their first launch. */
async function launchLearner(tx: Tx, pkg: PackageRow, actor: z.infer<typeof Actor>, lmsOrigin: string) {
  const [mapped] = await tx<{ userId: string }[]>`
      select user_id from cmi5_actors where lms_origin = ${lmsOrigin} and home_page = ${actor.account.homePage} and name = ${actor.account.name}
    `;
  let userId = mapped?.userId;
  const created = !userId;
  if (!userId) {
    const email = `cmi5-${createHash("sha256").update(`${lmsOrigin}|${actor.account.homePage}|${actor.account.name}`).digest("hex").slice(0, 20)}@cmi5.invalid`;
    const [u] = await tx<{ id: string }[]>`
        insert into users (tenant_id, email, name, roles) values (${pkg.tenantId}, ${email}, ${actor.name || "LMS learner"}, '{student}')
        on conflict (tenant_id, email) do update set name = excluded.name
        returning id
      `;
    userId = u!.id;
    await tx`insert into cmi5_actors (tenant_id, lms_origin, home_page, name, user_id) values (${pkg.tenantId}, ${lmsOrigin}, ${actor.account.homePage}, ${actor.account.name}, ${userId})`;
    await appendEvent(tx, pkg.tenantId, "user.created", { userId, email, roles: ["student"] }, `users/${userId}`);
    await audit(tx, {
      tenantId: pkg.tenantId,
      actorId: null,
      action: "cmi5.user_linked",
      target: `user:${userId}`,
      details: { packageId: pkg.id },
    });
  }
  const [user] = await tx<
    { id: string; name: string; email: string; erasedAt: Date | null; suspendedAt: Date | null }[]
  >`
      select id, name, email, erased_at, suspended_at from users where id = ${userId}
    `;
  if (!user || user.erasedAt) throw new HttpError(403, "erased", "this account has been erased");
  // A suspended membership gets no session this way either.
  if (user.suspendedAt)
    throw new HttpError(
      403,
      "membership_suspended",
      "this membership is suspended; ask the organisation's administrators",
    );
  return { user, userId, created };
}

/** What a launch brings into the organisation's transaction. */
interface TenantLaunch {
  pkg: PackageRow;
  q: z.infer<typeof LaunchQuery>;
  actor: z.infer<typeof Actor>;
  origins: LmsOrigins;
  token: string;
  launchData: LaunchData;
  kms: PlatformKms;
  config: Config;
}

/** In the organisation: the learner, the record of the launch and its session, and the claims to sign in with. */
async function launchInTenant(tx: Tx, { pkg, q, actor, origins, token, launchData, kms, config }: TenantLaunch) {
  const lo = await catalog.learningObjectContext(tx, q.au);
  if (!lo || lo.courseId !== pkg.courseId) throw notFound("assignable unit");
  // The LMS learner gets their own learner account (xAPI agents carry no verified email to link by).
  // An actor is the word of the LMS the package is bound to, and of that LMS only: another LMS
  // naming the same agent gets a person of its own, never this one.
  const lmsOrigin = `${origins.fetch} ${origins.endpoint}`;
  const { user, userId, created } = await launchLearner(tx, pkg, actor, lmsOrigin);
  // A guest of the launch: erased 24 hours after it at the latest (ADR 0429).
  await guestLaunched(tx, userId);
  // Every launch is on record: which package, which LMS, whether a person was made.
  await audit(tx, {
    tenantId: pkg.tenantId,
    actorId: null,
    action: "cmi5.launched",
    target: `user:${userId}`,
    details: { packageId: pkg.id, lmsOrigin, created },
  });
  const [session] = await tx<{ id: string }[]>`
      insert into cmi5_sessions (tenant_id, package_id, user_id, learning_object_id, activity_id, registration, actor, endpoint, auth_token, launch_mode, return_url)
      values (${pkg.tenantId}, ${pkg.id}, ${userId}, ${q.au}, ${q.activityId}, ${q.registration}, ${tx.json(actor)}, ${q.endpoint},
              ${kms.sealSecret(token)}, ${launchData.launchMode ?? "Normal"}, ${webReturnUrl(launchData.returnURL, config.env)})
      returning id
    `;
  // The course it launched and nothing else.
  const claims: Claims = {
    sub: user.id,
    tid: pkg.tenantId,
    roles: ["student"],
    name: user.name,
    email: user.email,
    lms: { course: pkg.courseId },
  };
  return { claims, session: session!, courseId: lo.courseId };
}

/** The services the cmi5 routes use. */
interface Cmi5Deps {
  sql: Sql;
  redis: Redis;
  links: LinkDeps;
  config: Config;
  kms: PlatformKms;
  issue: (c: Claims) => string;
}

/** What the cmi5 route groups share, built once per registration. */
function cmi5Context(app: FastifyInstance, { sql, redis, links, config, kms, issue }: Cmi5Deps) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  return { sql, redis, links, config, kms, issue, authoring };
}

type Cmi5Context = ReturnType<typeof cmi5Context>;

/** Trainers export a course as a cmi5 package, list its exports and revoke one. */
function registerExportRoutes(app: FastifyInstance, shared: Cmi5Context): void {
  const { sql, config, authoring } = shared;
  /** Exports a course as a cmi5 package; its links work until the export is revoked. */
  app.post("/v1/courses/:id/exports/cmi5", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const { pkg, course } = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const course = await catalog.getCourse(tx, id);
      if (!course) throw notFound("course");
      if (course.status !== "published")
        throw new HttpError(409, "not_published", "publish the course before exporting it");
      const [pkg] = await tx<{ id: string }[]>`
        insert into cmi5_packages (tenant_id, course_id, created_by) values (${user.tid}, ${id}, ${user.sub}) returning id
      `;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "cmi5.exported",
        target: `course:${id}`,
        details: { packageId: pkg!.id },
      });
      return { pkg: pkg!, course };
    });
    const archive = zip([
      { name: "cmi5.xml", data: courseStructure(course, { apiUrl: config.cell.apiUrl, packageId: pkg.id }) },
    ]);
    return reply
      .header("content-type", "application/zip")
      .header("content-disposition", `attachment; filename="${course.slug}-cmi5.zip"`)
      .header("x-cmi5-package", pkg.id)
      .send(archive);
  });

  app.get("/v1/courses/:id/exports", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<{ id: string; createdAt: Date; revokedAt: Date | null; launches: number }[]>`
      select p.id, p.created_at, p.revoked_at, (select count(*)::int from cmi5_sessions s where s.package_id = p.id) as launches
      from cmi5_packages p where p.course_id = ${id} order by p.created_at desc
    `,
    );
    return {
      exports: rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt.toISOString(),
        revokedAt: r.revokedAt?.toISOString() ?? null,
        launches: r.launches,
      })),
    };
  });

  app.delete("/v1/cmi5/packages/:id", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const rows = await tx`update cmi5_packages set revoked_at = now() where id = ${id} and revoked_at is null`;
      if (rows.count === 0) throw notFound("export");
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "cmi5.revoked", details: { packageId: id } });
    });
    return reply.status(204).send();
  });
}

/** The LMS launches an assignable unit (cmi5 §8). */
function registerLaunchRoutes(app: FastifyInstance, shared: Cmi5Context): void {
  const { sql, redis, links, config, kms, issue } = shared;
  /**
   * AU launch (cmi5 §8): the LMS opens the AU URL with its launch parameters.
   * Academy fetches the auth token, reads LMS.LaunchData, records the session,
   * sends "initialized", and hands the learner to the web app.
   */
  app.get("/v1/cmi5/launch", async (req, reply) => {
    const q = LaunchQuery.parse(req.query);
    let actor: z.infer<typeof Actor>;
    try {
      actor = Actor.parse(JSON.parse(q.actor));
    } catch {
      throw new HttpError(400, "cmi5_actor", "the launch actor must be an xAPI agent with an account");
    }
    // The package id tells us the organisation; the LMS it was first launched from is bound to it
    // (migration 0449): the actor is the LMS's word, so only that LMS may name one.
    const [pkg] = await sql<PackageRow[]>`
      select id, tenant_id, course_id, revoked_at, lms_fetch_origin, lms_endpoint_origin from cmi5_packages where id = ${q.pkg}
    `;
    if (!pkg) throw notFound("package");
    if (pkg.revokedAt) throw new HttpError(410, "cmi5_revoked", "this course export has been withdrawn");
    const origins = { fetch: new URL(q.fetch).origin, endpoint: new URL(q.endpoint).origin };
    // Before any request goes out: a launch from another LMS asks nothing of it.
    if (otherLms(pkg, origins)) throw refuseOtherLms();

    const token = await Cmi5Lms.fetchToken(q.fetch).catch((err: Error) => {
      throw new HttpError(502, "cmi5_fetch", err.message);
    });
    const lms = new Cmi5Lms(q.endpoint, token);
    const ctx: LaunchContext = {
      endpoint: q.endpoint,
      fetch: q.fetch,
      registration: q.registration,
      activityId: q.activityId,
      actor,
    };
    const launchData = await lms.launchData(ctx).catch((err: Error) => {
      throw new HttpError(502, "cmi5_launch_data", err.message);
    });
    await bindPackage(sql, pkg, origins);

    const { claims, session, courseId } = await withTenant(sql, { tenantId: pkg.tenantId }, (tx) =>
      launchInTenant(tx, { pkg, q, actor, origins, token, launchData, kms, config }),
    );

    await lms.send(
      cmi5Statement("initialized", {
        actor,
        activityId: q.activityId,
        registration: q.registration,
        sessionId: session.id,
      }),
    );
    const next = `/lms/${courseId}/${q.au}`;
    // A one-time ticket, not the session itself, in the address.
    const guestToken = issue(claims);
    // An identity its person linked to their account asks "is this you?" first (ADR 0429, point 8).
    const linked = await linkedLaunch(links, {
      tenantId: pkg.tenantId,
      guestUserId: claims.sub,
      guestToken,
      courseId,
      next,
      launchPage: "/lms/confirm",
      cmi5Session: session.id,
    });
    if (linked) return reply.redirect(linked, 302);
    const ticket = await launchTicket(redis, guestToken);
    return reply.redirect(
      `${config.webUrl}/cmi5/launch#ticket=${encodeURIComponent(ticket)}&next=${encodeURIComponent(next)}&session=${session.id}`,
      302,
    );
  });
}

/** The learner leaves the assignable unit. */
function registerTerminateRoutes(app: FastifyInstance, shared: Cmi5Context): void {
  const { sql, config, kms } = shared;
  /** The learner leaves the AU: "terminated", and where the LMS wants them to go back to. */
  app.post("/v1/cmi5/sessions/:id/terminate", { preHandler: [app.authenticate] }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const s = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [s] = await tx<
        SessionRow[]
      >`select * from cmi5_sessions where id = ${id} and user_id = ${user.sub} for update`;
      if (!s) throw notFound("session");
      if (s.status === "terminated") throw new HttpError(409, "cmi5_terminated", "this session has already ended");
      await tx`update cmi5_sessions set status = 'terminated', terminated_at = now() where id = ${id}`;
      return s;
    });
    const lms = new Cmi5Lms(s.endpoint, kms.openSecret(s.authToken!));
    await lms.send(
      cmi5Statement("terminated", {
        actor: s.actor,
        activityId: s.activityId,
        registration: s.registration,
        sessionId: s.id,
        result: { duration: duration(s.createdAt) },
      }),
    );
    // The LMS's token isn't needed any more.
    await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx`update cmi5_sessions set auth_token = null where id = ${s.id}`,
    );
    // The launch is over and the LMS has its result: the guest goes with the next sweep (ADR 0429).
    await guestDone(sql, user.sub);
    // Sessions stored before the check above may hold any address: it is checked again on the way out.
    return { returnUrl: webReturnUrl(s.returnUrl, config.env) };
  });
}

/** Registers the cmi5 export, launch and terminate routes on the app. */
export async function cmi5Routes(app: FastifyInstance, deps: Cmi5Deps) {
  const shared = cmi5Context(app, deps);
  registerExportRoutes(app, shared);
  registerLaunchRoutes(app, shared);
  registerTerminateRoutes(app, shared);
}
