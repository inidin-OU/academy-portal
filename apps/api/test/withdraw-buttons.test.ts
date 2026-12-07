import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type {
  AuthResponse,
  CourseFeatureOrderView,
  CourseOfferPurchase,
  CourseOrderView,
  MyPurchase,
} from "@academy/contracts";
import {
  bearer,
  companionHomeOf,
  createTestApp,
  draftCourse,
  operatorSession,
  publishOrganisation,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";
import { orderWithdrawableUntil } from "../src/modules/terminations/withdrawable.js";

/**
 * The withdrawal button right at each purchase (Art. 9, 11a, 16 Consumer Rights Directive; VÕS §§ 53,
 * 56): the server decides until when, in the signed-in reads the pages already load, and only for the
 * person's own purchases.
 */
let ctx: TestContext;
// Each case builds organisations, accounts and purchases first.
vi.setConfig({ testTimeout: 120_000 });
beforeAll(async () => {
  ctx = await createTestApp({ webUrl: "https://academy.example.com" });
}, 120000);
afterAll(async () => {
  await ctx.close();
});

const sql = () => ctx.services.sql;
const DAY = 86_400_000;
const get = (who: AuthResponse, url: string) => ctx.app.inject({ method: "GET", url, headers: bearer(who.token) });
const ago = (days: number) => new Date(Date.now() - days * DAY);
const later = (days: number) => new Date(Date.now() + days * DAY);
const near = (iso: string | null | undefined, at: Date) =>
  !!iso && Math.abs(new Date(iso).getTime() - at.getTime()) < 5000;

/** An organisation selling a course. */
async function seller() {
  const owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const { course } = await draftCourse(ctx.app, owner.token, "Selling course");
  const [t] = await sql()<{ name: string }[]>`select name from tenants where id = ${owner.user.tenantId}`;
  return { owner, course, name: t!.name, tenantId: owner.user.tenantId };
}
type Seller = Awaited<ReturnType<typeof seller>>;

/** A consumer with a platform account who joined the organisation. */
async function buyer(shop: Seller) {
  const email = `${uniqueSlug("buyer")}@withdraw.test`;
  const session = await operatorSession(ctx, email);
  const inside = (
    await ctx.app.inject({
      method: "POST",
      url: `/v1/public/orgs/${shop.owner.slug}/join`,
      headers: bearer(session.token),
    })
  ).json() as AuthResponse;
  const [a] = await sql()<{ id: string }[]>`select id from accounts where email = ${email}`;
  return { email, accountId: a!.id, session, inside, userId: inside.user.id, home: () => companionHomeOf(ctx, inside) };
}

interface Order {
  course?: string;
  live?: string;
  mentoring?: string;
  status?: string;
  method?: "checkout" | "invoice";
  createdAt?: Date;
  paidAt?: Date | null;
  refundedAt?: Date | null;
  waiver?: "content" | "service" | null;
  twoStep?: boolean;
  access?: Date | null;
}
async function order(shop: Seller, userId: string, o: Order): Promise<string> {
  const created = o.createdAt ?? new Date();
  const [r] = await sql()<{ id: string }[]>`
    insert into orders (tenant_id, course_id, live_session_id, mentoring_package_id, user_id, amount_cents, currency, customer_email, status, payment_method,
      created_at, paid_at, refunded_at, waiver_at, waiver_kind, waiver_two_step, access_granted_at)
    values (${shop.tenantId}, ${o.course ?? null}, ${o.live ?? null}, ${o.mentoring ?? null}, ${userId}, 4900, 'eur', 'buyer@withdraw.test', ${o.status ?? "paid"}, ${o.method ?? "checkout"},
      ${created}, ${o.paidAt === undefined ? created : o.paidAt}, ${o.refundedAt ?? null}, ${o.waiver ? created : null}, ${o.waiver ?? null}, ${o.twoStep ?? false}, ${o.access ?? null})
    returning id`;
  return r!.id;
}
async function liveSession(shop: Seller, startsAt: Date, status = "scheduled"): Promise<string> {
  const [s] = await sql()<
    { id: string }[]
  >`insert into live_sessions (tenant_id, title, scheduled_start, host_id, status)
    values (${shop.tenantId}, 'Live date', ${startsAt}, ${shop.owner.user.id}, ${status}) returning id`;
  return s!.id;
}
async function mentoring(shop: Seller, menteeId: string, used: number, total = 2): Promise<{ orderId: string }> {
  const [p] = await sql()<
    { id: string }[]
  >`insert into mentoring_packages (tenant_id, mentor_id, title, sessions, price_cents, currency)
    values (${shop.tenantId}, ${shop.owner.user.id}, 'Two talks', ${total}, 9900, 'eur') returning id`;
  const [w] = await sql()<
    { id: string }[]
  >`insert into mentoring_workspaces (tenant_id, mentor_id, mentee_id) values (${shop.tenantId}, ${shop.owner.user.id}, ${menteeId})
    on conflict do nothing returning id`;
  const workspace =
    w ??
    (
      await sql()<
        { id: string }[]
      >`select id from mentoring_workspaces where mentor_id = ${shop.owner.user.id} and mentee_id = ${menteeId}`
    )[0]!;
  const orderId = await order(shop, menteeId, { mentoring: p!.id, waiver: "service" });
  await sql()`insert into mentoring_purchases (tenant_id, workspace_id, package_id, order_id, title, sessions_total, sessions_used)
    values (${shop.tenantId}, ${workspace.id}, ${p!.id}, ${orderId}, 'Two talks', ${total}, ${used})`;
  return { orderId };
}

const purchases = async (who: AuthResponse) => {
  const res = await get(who, "/v1/me/purchases");
  expect(res.statusCode, res.body).toBe(200);
  return new Map((res.json().purchases as MyPurchase[]).map((p) => [p.id, p]));
};

describe("withdrawal button at a purchase from an organisation (GET /v1/me/purchases)", () => {
  it("says until when for each kind, and none where the right is gone", async () => {
    const shop = await seller();
    const p = await buyer(shop);
    const now = new Date();
    const waived = await order(shop, p.userId, { course: shop.course.id, waiver: "content", twoStep: true });
    const singleBox = await order(shop, p.userId, {
      course: shop.course.id,
      waiver: "content",
      twoStep: false,
      createdAt: ago(2),
    });
    const old = await order(shop, p.userId, { course: shop.course.id, createdAt: ago(20) });
    const refunded = await order(shop, p.userId, { course: shop.course.id, status: "refunded", refundedAt: now });
    const unpaid = await order(shop, p.userId, { course: shop.course.id, status: "pending", paidAt: null });
    const onInvoice = await order(shop, p.userId, {
      course: shop.course.id,
      status: "pending",
      method: "invoice",
      paidAt: null,
      waiver: "content",
      twoStep: true,
      createdAt: ago(1),
    });
    const onInvoiceOpen = await order(shop, p.userId, {
      course: shop.course.id,
      status: "pending",
      method: "invoice",
      paidAt: null,
      waiver: "content",
      twoStep: true,
      access: now,
    });
    const soon = await liveSession(shop, later(3));
    const liveSoon = await order(shop, p.userId, { live: soon, waiver: "service" });
    const liveLater = await order(shop, p.userId, { live: await liveSession(shop, later(30)) });
    const liveStarted = await order(shop, p.userId, {
      live: await liveSession(shop, new Date(Date.now() - 3600_000), "live"),
      waiver: "service",
    });
    const mentoringOpen = await mentoring(shop, p.userId, 1);
    const mentoringDone = await mentoring(shop, p.userId, 2);

    const mine = await purchases(p.session);
    // A course with both statements, access given: the right ended with it (Art. 16 (m)).
    expect(mine.get(waived)!.withdrawableUntil).toBeNull();
    // The single waiver box of before: the 14 days, as the confirmation's objection allows.
    expect(near(mine.get(singleBox)!.withdrawableUntil, new Date(ago(2).getTime() + 14 * DAY))).toBe(true);
    expect(mine.get(old)!.withdrawableUntil).toBeNull();
    expect(mine.get(refunded)!.withdrawableUntil).toBeNull();
    expect(mine.get(unpaid)!.withdrawableUntil).toBeNull();
    // Booked on invoice: the contract is made at booking; access not started yet, so the waiver hasn't taken effect.
    expect(near(mine.get(onInvoice)!.withdrawableUntil, new Date(ago(1).getTime() + 14 * DAY))).toBe(true);
    expect(mine.get(onInvoiceOpen)!.withdrawableUntil).toBeNull();
    // A live date: until it starts, at the latest the 14 days; once it started, none.
    expect(near(mine.get(liveSoon)!.withdrawableUntil, later(3))).toBe(true);
    expect(near(mine.get(liveLater)!.withdrawableUntil, later(14))).toBe(true);
    expect(mine.get(liveStarted)!.withdrawableUntil).toBeNull();
    // Mentoring: the 14 days, none once every appointment was used and held.
    expect(near(mine.get(mentoringOpen.orderId)!.withdrawableUntil, later(14))).toBe(true);
    expect(mine.get(mentoringDone.orderId)!.withdrawableUntil).toBeNull();
  });

  it("never shows anyone else's purchases, and an organisation's own account gets no button", async () => {
    const shop = await seller();
    const a = await buyer(shop),
      b = await buyer(shop);
    const own = await order(shop, a.userId, { course: shop.course.id });
    const theirs = await order(shop, b.userId, { course: shop.course.id });
    const forA = await purchases(a.session);
    expect([...forA.keys()]).toEqual([own]);
    expect(forA.get(own)!.withdrawableUntil).not.toBeNull();
    expect([...(await purchases(b.session)).keys()]).toEqual([theirs]);
    // A business has no consumer right of withdrawal (ADR 0281): the button isn't offered.
    const staff = await order(shop, shop.owner.user.id, { course: shop.course.id });
    expect((await purchases(shop.owner)).get(staff)!.withdrawableUntil).toBeNull();
  });

  it("the button's reference sends the declaration to the organisation of that purchase only", async () => {
    const a = await seller(),
      b = await seller();
    const p = await buyer(a);
    const inB = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/public/orgs/${b.owner.slug}/join`,
        headers: bearer(p.session.token),
      })
    ).json() as AuthResponse;
    const id = await order(a, p.userId, { course: a.course.id });
    await order(b, inB.user.id, { course: b.course.id });
    // What the web puts in the link: the organisation's name and the purchase's id.
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/contracts/terminate",
      headers: bearer(p.session.token),
      payload: { kind: "withdraw", contract: "organisation", reference: `${a.name} · ${id}` },
    });
    expect(res.statusCode, res.body).toBe(200);
    const [row] = await sql()<{ forwarded: { tenantId: string }[]; needsReview: boolean }[]>`
      select forwarded, needs_review from premium_terminations where email = ${p.email} order by received_at desc limit 1`;
    expect(row!.forwarded.map((f) => f.tenantId)).toEqual([a.tenantId]);
    expect(row!.needsReview).toBe(false);
  });

  it("routes by the purchase's id before any name, and only by the person's own purchases", async () => {
    const a = await seller(),
      b = await seller();
    const p = await buyer(a);
    const inB = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/public/orgs/${b.owner.slug}/join`,
        headers: bearer(p.session.token),
      })
    ).json() as AuthResponse;
    const idA = await order(a, p.userId, { course: a.course.id });
    await order(b, inB.user.id, { course: b.course.id });
    const declare = async (reference: string) => {
      const res = await ctx.app.inject({
        method: "POST",
        url: "/v1/contracts/terminate",
        headers: bearer(p.session.token),
        payload: { kind: "withdraw", contract: "organisation", reference },
      });
      expect(res.statusCode, res.body).toBe(200);
      const [row] = await sql()<{ forwarded: { tenantId: string }[] | null }[]>`
        select forwarded from premium_terminations where email = ${p.email} order by received_at desc limit 1`;
      return (row!.forwarded ?? []).map((f) => f.tenantId);
    };
    // The id of A's purchase wins even if B's name happens to appear too: nothing goes to B.
    expect(await declare(`${b.name} · ${idA}`)).toEqual([a.tenantId]);
    // Someone else's purchase id in B routes nothing; the name decides as before.
    const other = await buyer(b);
    const foreign = await order(b, other.userId, { course: b.course.id });
    expect(await declare(`${a.name} · ${foreign}`)).toEqual([a.tenantId]);
  });

  it("decides a live date in a series by its first date, and ignores cancelled ones", () => {
    const base = {
      kind: "live" as const,
      status: "paid" as const,
      paymentMethod: "checkout" as const,
      createdAt: new Date(),
      paidAt: new Date(),
      refundedAt: null,
      waiverAt: null,
      waiverKind: null,
      waiverTwoStep: false,
      accessGrantedAt: null,
      performed: false,
    };
    expect(orderWithdrawableUntil({ ...base, startsAt: null })).not.toBeNull();
    expect(orderWithdrawableUntil({ ...base, startsAt: new Date(Date.now() - 1000) })).toBeNull();
  });
});

describe("withdrawal button at a course on request and its features (GET /v1/companion/orders)", () => {
  it("offers it for what was bought with money, until the course is being made after both statements", async () => {
    const shop = await seller();
    const p = await buyer(shop),
      other = await buyer(shop);
    // A free learner's courses on request are in their companion's home, the platform's (ADR 0352).
    const courseOrder = async (who: typeof p, pay: string, status: string, twoStep: boolean, paidAt = new Date()) => {
      const home = await who.home();
      return (
        await sql()<{ id: string }[]>`
      insert into course_orders (account_id, tenant_id, user_id, size, pay, points, amount_cents, currency, status, waiver_at, waiver_two_step, paid_at)
      values (${who.accountId}, ${home.tenantId}, ${home.userId}, 'short', ${pay}, ${pay === "points" ? 40 : null}, ${pay === "money" ? 1690 : null}, 'eur', ${status},
        ${pay === "money" ? paidAt : null}, ${twoStep}, ${paidAt}) returning id`
      )[0]!.id;
    };
    const making = await courseOrder(p, "money", "started", true);
    const waiting = await courseOrder(p, "money", "paid", true);
    const singleBox = await courseOrder(p, "money", "done", false);
    const points = await courseOrder(p, "points", "started", false);
    const late = await courseOrder(p, "money", "paid", false, ago(15));
    const refunded = await courseOrder(p, "money", "refunded", false);
    const theirs = await courseOrder(other, "money", "paid", false);
    // Later purchases of features for a course the person owns (ADR 0437).
    const home = await p.home();
    const [course] = await sql()<{ id: string }[]>`
      insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id) values (${home.tenantId}, ${`mine-${randomUUID().slice(0, 8)}`}, 'My course', '', ${home.userId}, ${p.accountId}) returning id`;
    const feature = async (pay: "points" | "money", status: string, twoStep: boolean, paidAt: Date | null) =>
      (
        await sql()<{ id: string }[]>`
      insert into course_feature_orders (account_id, course_id, pay, points, amount_cents, currency, status, waiver_at, waiver_two_step, created_at, paid_at)
      values (${p.accountId}, ${course!.id}, ${pay}, ${pay === "points" ? 5 : null}, ${pay === "money" ? 590 : null}, 'eur', ${status}, ${paidAt}, ${twoStep}, ${paidAt ?? new Date()}, ${paidAt}) returning id`
      )[0]!.id;
    const madeAtOnce = await feature("money", "paid", true, ago(1));
    const oneBox = await feature("money", "paid", false, ago(2));
    const withPoints = await feature("points", "paid", false, ago(1));
    const unpaid = await feature("money", "pending", false, null);

    const res = await get(p.inside, "/v1/companion/orders");
    expect(res.statusCode, res.body).toBe(200);
    const { orders, features } = res.json() as { orders: CourseOrderView[]; features: CourseFeatureOrderView[] };
    const by = new Map(orders.map((o) => [o.id, o]));
    expect(by.has(theirs)).toBe(false);
    expect(by.get(making)!.withdrawableUntil).toBeNull();
    expect(near(by.get(waiting)!.withdrawableUntil, later(14))).toBe(true);
    expect(near(by.get(singleBox)!.withdrawableUntil, later(14))).toBe(true);
    expect(by.get(points)!.withdrawableUntil).toBeNull();
    expect(by.get(late)!.withdrawableUntil).toBeNull();
    expect(by.get(refunded)!.withdrawableUntil).toBeNull();
    // Features with money and both statements: made at once, no button; with one box: the 14 days; with points: part of Pro; unpaid: not listed.
    const f = new Map(features.map((x) => [x.id, x]));
    expect(f.has(unpaid)).toBe(false);
    expect(f.get(madeAtOnce)!.withdrawableUntil).toBeNull();
    expect(near(f.get(oneBox)!.withdrawableUntil, new Date(ago(2).getTime() + 14 * DAY))).toBe(true);
    expect(f.get(withPoints)!.withdrawableUntil).toBeNull();
  });
});

describe("withdrawal button at a course offer (GET /v1/me/course-offers)", () => {
  it("offers it within the 14 days unless access started after both statements", async () => {
    const shop = await seller();
    const p = await buyer(shop);
    const [offer] = await sql()<{ id: string }[]>`insert into course_offers (tenant_id, snapshot, status)
      values (${shop.tenantId}, ${sql().json({ title: "Bundle", description: "", interval: "once", amountCents: 4900, currency: "eur", courses: [] })}, 'published') returning id`;
    const purchase = async (twoStep: boolean, status = "active") =>
      (
        await sql()<{ id: string }[]>`
      insert into course_offer_purchases (tenant_id, offer_id, user_id, stripe_account, stripe_live, status, waiver_at, waiver_two_step)
      values (${shop.tenantId}, ${offer!.id}, ${p.userId}, 'organisation', false, ${status}, now(), ${twoStep}) returning id`
      )[0]!.id;
    const waived = await purchase(true),
      singleBox = await purchase(false),
      pending = await purchase(false, "pending");
    const res = await get(p.session, "/v1/me/course-offers");
    expect(res.statusCode, res.body).toBe(200);
    const by = new Map((res.json().purchases as CourseOfferPurchase[]).map((x) => [x.id, x]));
    expect(by.get(waived)!.withdrawableUntil).toBeNull();
    expect(near(by.get(singleBox)!.withdrawableUntil, later(14))).toBe(true);
    expect(by.get(pending)!.withdrawableUntil).toBeNull();
    // The organisation's own list has no such field.
    const admin = (await get(shop.owner, "/v1/admin/course-offers")).json().purchases as CourseOfferPurchase[];
    expect(admin.find((x) => x.id === waived)).not.toHaveProperty("withdrawableUntil");
  });
});
