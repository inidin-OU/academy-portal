/** Mentoring packages: mentors offer them, admins set prices, people take free ones and follow their orders. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  MentoringPackageRequest,
  topics,
  type MentoringOrderStatus,
  type MentoringPackage,
  type MentoringPurchase,
} from "@academy/contracts";
import { asSystem, withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { can, requirePermission, type Claims } from "../../auth/plugin.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import { workspaceFor } from "./access.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

const IdParams = z.object({ id: z.uuid() });
/** Packages a mentor may offer at once. */
const MAX_PACKAGES = 20;

interface PackageRow {
  id: string;
  mentorId: string;
  title: string;
  description: string;
  sessions: number;
  priceCents: number | null;
  currency: string;
  validDays: number | null;
  active: boolean;
}

/** The columns of a package, for queries that add their own conditions. */
export const PACKAGE_SELECT = (tx: Tx) => tx`
  select id, mentor_id, title, description, sessions, price_cents, currency, valid_days, active from mentoring_packages
`;
/** A package row as the API shows it. */
export const toPackage = (p: PackageRow): MentoringPackage => ({ ...p });

/** A mentor's packages on offer, cheapest first (free ones before paid ones). */
export async function packagesOf(tx: Tx, mentorIds: string[]): Promise<Map<string, MentoringPackage[]>> {
  const out = new Map<string, MentoringPackage[]>();
  if (!mentorIds.length) return out;
  const rows = await tx<PackageRow[]>`
    ${PACKAGE_SELECT(tx)} where mentor_id in ${tx(mentorIds)} and active
    order by price_cents nulls first, sessions, title
  `;
  for (const r of rows) out.set(r.mentorId, [...(out.get(r.mentorId) ?? []), toPackage(r)]);
  return out;
}

const VALID = (tx: Tx) =>
  tx`status = 'active' and sessions_used < sessions_total and (valid_until is null or valid_until > now())`;

/** A workspace's purchased packages with their sessions used, newest first. */
export async function purchasesOf(tx: Tx, workspaceId: string): Promise<MentoringPurchase[]> {
  const rows = await tx<
    (Omit<MentoringPurchase, "validUntil" | "createdAt"> & { validUntil: Date | null; createdAt: Date })[]
  >`
    select id, title, sessions_total, sessions_used, valid_until, status, created_at from mentoring_purchases
    where workspace_id = ${workspaceId} order by created_at desc
  `;
  return rows.map((r) => ({
    ...r,
    validUntil: r.validUntil?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** Takes one appointment from the oldest package that still has some; null when none is left. */
export async function takeCredit(tx: Tx, workspaceId: string): Promise<string | null> {
  const [p] = await tx<{ id: string }[]>`
    select id from mentoring_purchases where workspace_id = ${workspaceId} and ${VALID(tx)}
    order by created_at limit 1 for update
  `;
  if (!p) return null;
  await tx`update mentoring_purchases set sessions_used = sessions_used + 1 where id = ${p.id}`;
  return p.id;
}

/** A cancelled appointment goes back to its package. */
export async function returnCredit(tx: Tx, purchaseId: string | null): Promise<void> {
  if (purchaseId)
    await tx`update mentoring_purchases set sessions_used = greatest(sessions_used - 1, 0) where id = ${purchaseId}`;
}

/**
 * Gives a package's appointments to the buyer's workspace with the mentor (opened if they have none).
 * Runs for the platform (after a payment, or a free package taken by the buyer), so it lifts the
 * membership rule for the rest of the transaction. Returns the workspace.
 */
export async function grantPackage(
  tx: Tx,
  tenantId: string,
  packageId: string,
  buyerId: string,
  orderId: string | null,
): Promise<string> {
  await asSystem(tx);
  const [p] = await tx<PackageRow[]>`${PACKAGE_SELECT(tx)} where id = ${packageId}`;
  if (!p) throw notFound("package");
  const workspaceId = await workspaceFor(tx, tenantId, p.mentorId, buyerId);
  await tx`
    insert into mentoring_purchases (tenant_id, workspace_id, package_id, order_id, title, sessions_total, valid_until)
    values (${tenantId}, ${workspaceId}, ${p.id}, ${orderId}, ${p.title}, ${p.sessions},
            ${p.validDays ? tx`now() + make_interval(days => ${p.validDays})` : null})
    on conflict (order_id) where order_id is not null do nothing
  `;
  await tx`update mentoring_workspaces set updated_at = now() where id = ${workspaceId}`;
  return workspaceId;
}

/** A refunded order takes its package's remaining appointments away (those booked stay booked). */
export async function refundPackage(tx: Tx, orderId: string): Promise<void> {
  await asSystem(tx);
  await tx`update mentoring_purchases set status = 'refunded' where order_id = ${orderId}`;
}

/** What the mentoring package route groups share, built once per registration. */
function mentoringPackageContext(app: FastifyInstance, { sql, hub }: { sql: Sql; hub: RealtimeHub }) {
  const authed = { preHandler: [app.authenticate] };
  const mentors = { preHandler: [app.authenticate, requirePermission("mentor")] };
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };
  const scoped = (user: { tid: string; sub: string }) => ({ tenantId: user.tid, userId: user.sub });
  const priceAllowed = (user: Claims, priceCents: number | null | undefined) => {
    if (priceCents !== null && priceCents !== undefined && !can(user, "manageFinance"))
      throw new HttpError(403, "price_admin_only", "only accounting sets prices");
  };

  return { sql, hub, authed, mentors, admins, scoped, priceAllowed };
}

type MentoringPackageContext = ReturnType<typeof mentoringPackageContext>;

/** A mentor's own packages: listing, offering, editing and deleting them. */
function registerMentorPackageRoutes(app: FastifyInstance, shared: MentoringPackageContext): void {
  const { sql, authed, mentors, scoped, priceAllowed } = shared;
  app.get("/v1/mentors/me/packages", mentors, async (req) => {
    const user = req.user;
    const packages = await withTenant(sql, scoped(user), async (tx) =>
      (await tx<PackageRow[]>`${PACKAGE_SELECT(tx)} where mentor_id = ${user.sub} order by created_at`).map(toPackage),
    );
    return { packages };
  });

  app.post("/v1/mentors/me/packages", mentors, async (req, reply) => {
    const body = parseBody(MentoringPackageRequest, req.body);
    const user = req.user;
    priceAllowed(user, body.priceCents);
    const pkg = await withTenant(sql, scoped(user), async (tx) => {
      const [{ n }] =
        (await tx`select count(*)::int as n from mentoring_packages where mentor_id = ${user.sub}`) as unknown as [
          { n: number },
        ];
      if (n >= MAX_PACKAGES) throw new HttpError(409, "too_many_packages", `at most ${MAX_PACKAGES} packages`);
      const [row] = await tx<PackageRow[]>`
        insert into mentoring_packages (tenant_id, mentor_id, title, description, sessions, price_cents, currency, valid_days, active)
        values (${user.tid}, ${user.sub}, ${body.title}, ${body.description}, ${body.sessions}, ${body.priceCents}, ${body.currency}, ${body.validDays}, ${body.active})
        returning id, mentor_id, title, description, sessions, price_cents, currency, valid_days, active
      `;
      return toPackage(row!);
    });
    return reply.status(201).send({ package: pkg });
  });

  /** The mentor edits their package; admins edit any (and alone set or change prices). */
  app.put("/v1/mentoring/packages/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(MentoringPackageRequest, req.body);
    const user = req.user;
    const pkg = await withTenant(sql, scoped(user), async (tx) => {
      const [p] = await tx<PackageRow[]>`${PACKAGE_SELECT(tx)} where id = ${id}`;
      if (!p) throw notFound("package");
      const admin = can(user, "manageFinance");
      if (p.mentorId !== user.sub && !admin) throw notFound("package");
      if (!admin && (body.priceCents !== p.priceCents || (p.priceCents !== null && body.currency !== p.currency)))
        throw new HttpError(403, "price_admin_only", "only accounting sets prices");
      const [row] = await tx<PackageRow[]>`
        update mentoring_packages set title = ${body.title}, description = ${body.description}, sessions = ${body.sessions},
          price_cents = ${body.priceCents}, currency = ${body.currency}, valid_days = ${body.validDays}, active = ${body.active}, updated_at = now()
        where id = ${id}
        returning id, mentor_id, title, description, sessions, price_cents, currency, valid_days, active
      `;
      return toPackage(row!);
    });
    return { package: pkg };
  });

  /** Only a package nobody took yet can be deleted; otherwise it is switched off. */
  app.delete("/v1/mentoring/packages/:id", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, scoped(user), async (tx) => {
      const [p] = await tx<{ mentorId: string }[]>`select mentor_id from mentoring_packages where id = ${id}`;
      if (!p || (p.mentorId !== user.sub && !can(user, "manageFinance"))) throw notFound("package");
      // Purchases and orders are private to their workspaces: whether any exist is all this needs.
      await asSystem(tx);
      const [used] = await tx`
        select 1 from orders where mentoring_package_id = ${id} union all select 1 from mentoring_purchases where package_id = ${id} limit 1
      `;
      if (used) throw new HttpError(409, "package_in_use", "this package was taken already; switch it off instead");
      await tx`delete from mentoring_packages where id = ${id}`;
    });
    return reply.status(204).send();
  });
}

/** Every mentor's packages for admins, taking a free one, and following an order. */
function registerPackageOrderRoutes(app: FastifyInstance, shared: MentoringPackageContext): void {
  const { sql, hub, authed, admins, scoped } = shared;
  /** For admins: every mentor's packages, to set prices. */
  app.get("/v1/admin/mentoring-packages", admins, async (req) => {
    const user = req.user;
    const packages = await withTenant(sql, scoped(user), async (tx) => {
      const rows = await tx<(PackageRow & { mentorName: string })[]>`
        select p.id, p.mentor_id, u.name as mentor_name, p.title, p.description, p.sessions, p.price_cents, p.currency, p.valid_days, p.active
        from mentoring_packages p join users u on u.id = p.mentor_id
        order by u.name, p.created_at
      `;
      return rows.map(({ mentorName, ...p }) => ({ ...toPackage(p), mentorName }));
    });
    return { packages };
  });

  /** A free package: its appointments go to the workspace with the mentor right away. */
  app.post("/v1/mentoring/packages/:id/take", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const { workspaceId, mentorId } = await withTenant(sql, scoped(user), async (tx) => {
      const [p] = await tx<PackageRow[]>`${PACKAGE_SELECT(tx)} where id = ${id} and active`;
      if (!p) throw notFound("package");
      if (p.mentorId === user.sub) throw new HttpError(400, "own_package", "you cannot book yourself");
      if (p.priceCents !== null)
        throw new HttpError(402, "payment_required", "this package is paid: go to the checkout");
      return { workspaceId: await grantPackage(tx, user.tid, id, user.sub, null), mentorId: p.mentorId };
    });
    await hub
      .publish(topics.user(user.tid, mentorId), { kind: "mentoring.workspace", workspaceId })
      .catch(ignorePublishFailure);
    return { workspaceId };
  });

  /** The buyer follows their order while the payment confirms. */
  app.get("/v1/mentoring/orders/:id", authed, async (req): Promise<MentoringOrderStatus> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, scoped(user), async (tx) => {
      const [o] = await tx<{ status: MentoringOrderStatus["status"]; workspaceId: string | null }[]>`
        select o.status, (select p.workspace_id from mentoring_purchases p where p.order_id = o.id) as workspace_id
        from orders o where o.id = ${id} and o.user_id = ${user.sub} and o.mentoring_package_id is not null
      `;
      if (!o) throw notFound("order");
      return o;
    });
  });
}

/**
 * Mentoring packages: mentors offer them (prices only by admins, as for courses and live sessions);
 * people take free ones here, paid ones through the checkout (commerce routes).
 */
export async function mentoringPackageRoutes(app: FastifyInstance, deps: { sql: Sql; hub: RealtimeHub }) {
  const shared = mentoringPackageContext(app, deps);
  registerMentorPackageRoutes(app, shared);
  registerPackageOrderRoutes(app, shared);
}
