/** Material kits on courses and room projects: where kits go, a course's kit, its packages and the lists. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  KitPlace,
  PostalAddress,
  UpdateKitPackage,
  can,
  type CourseKit,
  type CourseKitPackage,
  type KitPackageCounts,
  type KitPackageStatus,
  type KitPlaceCourse,
  type KitPlaceProject,
} from "@academy/contracts";
import { requirePermission, type Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { PlatformKms } from "../../crypto/kms.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import * as catalog from "../catalog/repo.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "./access.js";
import { CSV_HEADERS, ExportQuery, csvCell, loadKitVersion, packingList, selfSourced } from "./classroom.js";

/**
 * Kits planned under teaching (ADR 0191): where the organisation's kits are used and can be
 * attached — its courses and the projects of rooms I teach — and a course's kit reaching its
 * participants like a room project's does: packing list, shipping list, each person's package.
 */
const CourseId = z.object({ id: z.uuid() });
const PackageId = CourseId.extend({ userId: z.uuid() });
const KitId = z.object({ id: z.uuid() });

type Counted = Partial<Record<KitPackageStatus, number>> | null;
/** People without a package row yet are open; rows of people who left don't count. */
function counts(participants: number, counted: Counted): KitPackageCounts {
  const sent = counted?.sent ?? 0,
    received = counted?.received ?? 0,
    problem = counted?.problem ?? 0;
  return { open: Math.max(0, participants - sent - received - problem), sent, received, problem };
}

/** A course's participants: active enrolments and the learners of classes it is assigned to. */
const PARTICIPANTS = (tx: Tx, courseId: string) => tx`
  select e.user_id from course_enrollments e where e.course_id = ${courseId} and e.status = 'active'
  union select m.user_id from course_class_assignments a join class_members m on m.class_id = a.class_id
    where a.course_id = ${courseId} and m.role = 'learner'`;

/**
 * Who may read the participants' postal addresses (ADR 0313): administrators, and the course's own
 * trainers: who made it, or who teaches a class it is assigned to (as course analytics). Other
 * trainers of the organisation see the packing list only.
 */
async function readsAddresses(
  tx: Tx,
  user: Pick<Claims, "sub" | "roles">,
  courseId: string,
  admin: boolean,
): Promise<boolean> {
  if (admin) return true;
  if (!can(user, "teach")) return false;
  const [teaches] = await tx`
    select 1 from courses where id = ${courseId} and created_by = ${user.sub}
    union all
    select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id
    where a.course_id = ${courseId} and m.user_id = ${user.sub} and m.role = 'teacher'
    limit 1`;
  return !!teaches;
}

async function participants(tx: Tx, courseId: string) {
  return tx<{ id: string; name: string | null; accountId: string | null }[]>`
    select u.id, u.name, u.account_id from users u
    where u.id in (${PARTICIPANTS(tx, courseId)}) and u.erased_at is null order by u.name, u.id limit 500`;
}

/** A course's kit version and status, or nothing when the course is not there. */
async function courseVersion(tx: Tx, courseId: string) {
  const [c] = await tx<{ id: string; versionId: string | null; status: string }[]>`
    select id, material_kit_version_id as version_id, status from courses where id = ${courseId}`;
  return c;
}

/** One line of the shipping list: the sealed address where there is one, and the package's status. */
function shippingRow(a: PostalAddress | null, name: string | null, status: string | undefined): unknown[] {
  return [
    a?.name ?? name ?? "",
    a?.line1 ?? "",
    a?.line2 ?? "",
    a?.postalCode ?? "",
    a?.city ?? "",
    a?.country ?? "",
    status ?? "open",
  ];
}

/** What the kit route parts share: built once per registration in courseKitRoutes. */
type KitRoutes = {
  app: FastifyInstance;
  sql: Sql;
  authed: {
    preHandler: [FastifyInstance["authenticate"], (req: FastifyRequest, reply: FastifyReply) => Promise<void>];
  };
  teaching: { preHandler: [FastifyInstance["authenticate"], ReturnType<typeof requirePermission>] };
  unseal: (sealed: string) => PostalAddress | null;
  hasAddress: (accountIds: string[]) => Promise<Set<string>>;
};

/** Registers the kit routes; the parts below share the options and helpers built here. */
export async function courseKitRoutes(app: FastifyInstance, { sql, kms }: { sql: Sql; kms: PlatformKms }) {
  const authed: KitRoutes["authed"] = {
    preHandler: [
      app.authenticate,
      async (_req: FastifyRequest, reply: FastifyReply) => {
        reply.header("Cache-Control", "private, no-store");
      },
    ],
  };
  const teaching: KitRoutes["teaching"] = { preHandler: [app.authenticate, requirePermission("teach")] };
  const unseal = (sealed: string): PostalAddress | null => {
    try {
      return PostalAddress.parse(JSON.parse(kms.openSecret(Buffer.from(sealed, "base64"))));
    } catch {
      return null;
    }
  };
  async function hasAddress(accountIds: string[]): Promise<Set<string>> {
    if (!accountIds.length) return new Set();
    const rows = await sql<
      { accountId: string }[]
    >`select account_id from account_addresses where account_id in ${sql(accountIds)}`;
    return new Set(rows.map((r) => r.accountId));
  }
  const ctx: KitRoutes = { app, sql, authed, teaching, unseal, hasAddress };
  registerPlacesRoute(ctx);
  registerPlaceRoutes(ctx);
  registerCourseKitRoute(ctx);
  registerPackageRoute(ctx);
  registerExportRoute(ctx);
}

// ── Where kits are used and can go ─────────────────────────────────────
function registerPlacesRoute({ app, sql, teaching }: KitRoutes) {
  /** The organisation's courses and the projects of rooms I teach, each with the kit it uses now. */
  app.get("/v1/kits/places", teaching, async (req) => {
    const user = req.user;
    const courses = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const rows = await tx<
        (Omit<KitPlaceCourse, "packages" | "participants"> & { participants: number | null; counted: Counted })[]
      >`
        select c.id, c.title, c.status, kv.kit_id, c.material_kit_version_id as kit_version_id, kv.number,
          case when c.material_kit_version_id is null then null else (
            select count(*)::int from (
              select e.user_id from course_enrollments e where e.course_id = c.id and e.status = 'active'
              union select m.user_id from course_class_assignments a join class_members m on m.class_id = a.class_id
                where a.course_id = c.id and m.role = 'learner') p) end as participants,
          (select json_object_agg(s.status, s.n) from (select status, count(*)::int as n from course_kit_packages p where p.course_id = c.id group by status) s) as counted
        from courses c left join material_kit_versions kv on kv.id = c.material_kit_version_id
        where c.status <> 'archived' order by c.title limit 500`;
      return rows.map(({ counted, participants, ...c }): KitPlaceCourse => ({
        ...c,
        participants: participants ?? 0,
        packages: counts(participants ?? 0, counted),
      }));
    });
    const actor = await creativeActor(sql, user);
    const projects = !actor.tenantId
      ? []
      : await withCreative(sql, actor, async (tx) => {
          const rows = await tx<(Omit<KitPlaceProject, "packages"> & { counted: Counted })[]>`
        select s.id as space_id, s.title as space_title, p.id as project_id, p.title as project_title,
          kv.kit_id, p.kit_version_id, kv.number,
          (select count(*)::int from creative_members m where m.space_id = s.id and m.status = 'active' and m.role = 'student') as participants,
          (select json_object_agg(k.status, k.n) from (select status, count(*)::int as n from creative_kit_packages x where x.project_id = p.id group by status) k) as counted
        from creative_spaces s join creative_projects p on p.space_id = s.id
        left join material_kit_versions kv on kv.id = p.kit_version_id
        where s.scope = 'organisation' and s.tenant_id = ${actor.tenantId} and s.status = 'active' and not p.archived
          and creative_member_role(s.id) in ('owner', 'trainer')
        order by s.title, p.title limit 300`;
          return rows.map(({ counted, ...p }): KitPlaceProject => ({
            ...p,
            packages: counts(p.participants, counted),
          }));
        });
    return { courses, projects };
  });
}

/** Attaching a kit to a course or a room project, and taking it off. */
function registerPlaceRoutes({ app, sql, teaching }: KitRoutes) {
  /** Attach a kit's current version to a course or a room project, or take it off again. */
  async function place(req: FastifyRequest, attach: boolean) {
    const { id } = KitId.parse(req.params);
    const body = parseBody(KitPlace, req.body);
    const user = req.user;
    if (body.courseId ? body.spaceId || body.projectId : !(body.spaceId && body.projectId))
      throw new HttpError(400, "kit_place", "name a course, or a room and one of its projects");
    if (body.courseId) {
      const courseId = body.courseId;
      return withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const [k] = await tx<{ versionId: string }[]>`
          select v.id as version_id from material_kits k join material_kit_versions v on v.kit_id = k.id
          where k.id = ${id} and (not k.archived or not ${attach}) order by v.number desc limit 1`;
        if (!k) throw notFound("kit");
        const c = await courseVersion(tx, courseId);
        if (!c) throw notFound("course");
        if (attach)
          await tx`update courses set material_kit_version_id = ${k.versionId}, updated_at = now() where id = ${courseId}`;
        else
          await tx`update courses set material_kit_version_id = null, updated_at = now() where id = ${courseId}
          and material_kit_version_id in (select id from material_kit_versions where kit_id = ${id})`;
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "course.material_changed",
          target: `course:${courseId}`,
          details: { kitVersionId: attach ? k.versionId : null },
        });
        return { ok: true };
      });
    }
    const actor = await creativeActor(sql, user);
    return withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, body.spaceId!, true, true);
      if (space.scope !== "organisation" || space.tenantId !== actor.tenantId) throw forbidden();
      const [k] = await tx<{ versionId: string }[]>`
        select v.id as version_id from material_kits k join material_kit_versions v on v.kit_id = k.id
        where k.id = ${id} and (not k.archived or not ${attach}) order by v.number desc limit 1`;
      if (!k) throw notFound("kit");
      const [p] = await tx<
        { id: string }[]
      >`select id from creative_projects where id = ${body.projectId!} and space_id = ${space.id} and not archived`;
      if (!p) throw notFound("creative project");
      if (attach) await tx`update creative_projects set kit_version_id = ${k.versionId} where id = ${p.id}`;
      else
        await tx`update creative_projects set kit_version_id = null where id = ${p.id}
        and kit_version_id in (select id from material_kit_versions where kit_id = ${id})`;
      await creativeEvent(tx, actor, space, "project.updated", p.id);
      return { ok: true };
    });
  }
  app.post("/v1/kits/:id/attach", teaching, (req) => place(req, true));
  app.post("/v1/kits/:id/detach", teaching, (req) => place(req, false));
}

// ── A course's kit and its packages ────────────────────────────────────

/** A course's kit: what it holds and, for its trainers, everyone's package. */
function registerCourseKitRoute({ app, sql, authed, hasAddress }: KitRoutes) {
  app.get("/v1/courses/:id/kit", authed, async (req): Promise<{ kit: CourseKit | null }> => {
    const { id } = CourseId.parse(req.params);
    const user = req.user;
    const manages = can(user, "teach");
    const admin = manages && can(user, "manageOrg") && !(await req.server.adminPaused(user));
    const found = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const c = await courseVersion(tx, id);
      if (!c || (!manages && !(await catalog.canAccess(tx, id, user.sub)))) throw notFound("course");
      if (!c.versionId) return null;
      const kit = await loadKitVersion(tx, c.versionId);
      if (!kit) return null;
      const people = await participants(tx, id);
      const addresses = manages && kit.delivery !== "self" && (await readsAddresses(tx, user, id, admin));
      if (kit.delivery === "self") return { kit, people, rows: [], addresses };
      // A trainer's first look lays out a package for everyone; later participants get theirs the same way.
      if (manages && c.status !== "archived" && people.length)
        await tx`
        insert into course_kit_packages (tenant_id, course_id, user_id) select ${user.tid}, ${id}, u from unnest(${people.map((x) => x.id)}::uuid[]) u
        on conflict do nothing`;
      const rows = await tx<{ userId: string; status: KitPackageStatus; problem: string }[]>`
        select user_id, status, problem from course_kit_packages where course_id = ${id}
          and ${manages ? tx`true` : tx`user_id = ${user.sub}`}`;
      return { kit, people, rows, addresses };
    });
    if (!found) return { kit: null };
    const { kit, people, rows, addresses } = found;
    // A list to get oneself: everyone sees the reference prices and shops, and there are no packages.
    if (kit.delivery === "self")
      return { kit: { kit, manages, addresses: false, packing: [], packages: [], totalCents: null } };
    const status = new Map(rows.map((r) => [r.userId, r]));
    const addressed = manages
      ? await hasAddress(people.flatMap((x) => (x.accountId ? [x.accountId] : [])))
      : new Set<string>();
    const shown = manages ? people : people.filter((x) => x.id === user.sub);
    const packages: CourseKitPackage[] = shown.map((x) => {
      const r = status.get(x.id);
      return {
        userId: x.id,
        name: x.name,
        status: r?.status ?? "open",
        problem: r?.problem ?? "",
        me: x.id === user.sub,
        hasAddress: manages ? (x.accountId ? addressed.has(x.accountId) : false) : null,
      };
    });
    return {
      kit: {
        // Learners see what they get, not what it costs (ADR 0086).
        kit: manages
          ? kit
          : {
              ...kit,
              items: kit.items.map((i) => ({ ...i, unitPriceCents: null })),
              shippingCents: null,
              totalCents: null,
            },
        manages,
        addresses,
        packing: manages ? packingList(kit.items, people.length) : [],
        packages,
        totalCents: manages && kit.totalCents !== null ? kit.totalCents * people.length : null,
      },
    };
  });
}

/** Marking a package sent, received or a problem. */
function registerPackageRoute({ app, sql, authed }: KitRoutes) {
  /** Trainers mark a package sent (or open again); its participant marks it received or reports a problem. */
  app.put("/v1/courses/:id/kit/packages/:userId", authed, async (req) => {
    const { id, userId } = PackageId.parse(req.params);
    const body = parseBody(UpdateKitPackage, req.body);
    const user = req.user;
    const manages = can(user, "teach"),
      own = userId === user.sub;
    if (
      manages ? !["open", "sent"].includes(body.status) && !own : !own || !["received", "problem"].includes(body.status)
    )
      throw forbidden();
    const problem = body.status === "problem" ? body.problem : "";
    if (body.status === "problem" && !problem)
      throw new HttpError(400, "creative_kit_problem", "describe what is missing or broken");
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const c = await courseVersion(tx, id);
      if (!c || (!manages && !(await catalog.canAccess(tx, id, user.sub)))) throw notFound("course");
      if (!c.versionId) throw notFound("kit");
      if (c.status === "archived") throw new HttpError(409, "archived", "this course is archived");
      if ((await loadKitVersion(tx, c.versionId))?.delivery === "self") throw selfSourced();
      const [p] = await tx`select 1 from users u where u.id = ${userId} and u.id in (${PARTICIPANTS(tx, id)})`;
      if (!p) throw notFound("participant");
      const rows =
        await tx`update course_kit_packages set status = ${body.status}, problem = ${problem}, updated_at = now()
        where course_id = ${id} and user_id = ${userId}`;
      if (!rows.count) {
        if (!manages) throw new HttpError(409, "creative_kit_pending", "your trainer has not sent the kits yet");
        await tx`insert into course_kit_packages (tenant_id, course_id, user_id, status, problem) values (${user.tid}, ${id}, ${userId}, ${body.status}, ${problem})`;
      }
      if (manages && !own)
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "course.kit_package",
          target: `course:${id}`,
          details: { userId, status: body.status },
        });
    });
    return { ok: true };
  });
}

/** The packing and shipping lists as CSV. */
function registerExportRoute({ app, sql, unseal }: KitRoutes) {
  /** Packing list for all participants, or the shipping list with addresses (every address read is on record). */
  app.get(
    "/v1/courses/:id/kit/export",
    { preHandler: [app.authenticate, requirePermission("teach", "manageOrg")] },
    async (req, reply) => {
      const { id } = CourseId.parse(req.params);
      const q = ExportQuery.parse(req.query);
      const user = req.user;
      // Trainers; the shipping list also administrators (readsAddresses).
      if (!can(user, "teach") && q.kind !== "shipping") throw forbidden();
      const admin = can(user, "manageOrg") && !(await req.server.adminPaused(user));
      const { kit, people, statuses } = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
        const c = await courseVersion(tx, id);
        if (!c) throw notFound("course");
        const kit = c.versionId ? await loadKitVersion(tx, c.versionId) : null;
        if (!kit) throw notFound("kit");
        if (kit.delivery === "self" && q.kind === "shipping") throw selfSourced();
        if (q.kind === "shipping" && !(await readsAddresses(tx, user, id, admin))) throw forbidden();
        const statuses = await tx<
          { userId: string; status: string }[]
        >`select user_id, status from course_kit_packages where course_id = ${id}`;
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: `course.kit_export.${q.kind}`,
          target: `course:${id}`,
        });
        return {
          kit,
          people: await participants(tx, id),
          statuses: new Map(statuses.map((s) => [s.userId, s.status])),
        };
      });
      const lines: unknown[][] = [[...CSV_HEADERS[q.kind][q.lang]]];
      if (q.kind === "packing")
        for (const line of packingList(kit.items, people.length)) lines.push([line.name, line.quantity, line.unit]);
      else {
        const accountIds = people.flatMap((x) => (x.accountId ? [x.accountId] : []));
        const sealed = accountIds.length
          ? await sql<{ accountId: string; sealed: string }[]>`
        select account_id, sealed from account_addresses where account_id in ${sql(accountIds)}`
          : [];
        const byAccount = new Map(sealed.map((s) => [s.accountId, s.sealed]));
        if (sealed.length)
          await sql`insert into account_address_reads ${sql(
            sealed.map((s) => ({
              accountId: s.accountId,
              tenantId: user.tid,
              readerUserId: user.sub,
              purpose: "kit_export",
              courseId: id,
            })),
          )}`;
        for (const x of people) {
          const s = x.accountId ? byAccount.get(x.accountId) : undefined;
          const a = s ? unseal(s) : null;
          lines.push(shippingRow(a, x.name, statuses.get(x.id)));
        }
      }
      reply
        .header("Content-Type", "text/csv; charset=utf-8")
        .header("Content-Disposition", `attachment; filename="kit-${q.kind}-${id.slice(0, 8)}.csv"`);
      return "﻿" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
    },
  );
}
