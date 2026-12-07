import { createPublicCourseTestApp } from "./public-fixtures.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  CompanionNotice,
  CourseOfferView,
  CourseOrderView,
  MentorConversation,
  MentorStreamEvent,
  SendMentorMessageRequest,
} from "@academy/contracts";
import { addUser, bearer, offerAiToLearners, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { loadConfig } from "../src/config.js";
import { applyCompanionEvent, balanceOf, onOrderJobChanged, startPaidOrders } from "../src/companion/orders.js";
import type { StripeEvent } from "../src/payments/stripe.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createPublicCourseTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (who: { token: string }, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

async function turn(user: AuthResponse, id: string, body: SendMentorMessageRequest) {
  const res = await call(user, "POST", `/v1/mentor/conversations/${id}/messages`, body);
  expect(res.statusCode, res.body).toBe(200);
  return res.body
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent)
    .find((e): e is Extract<MentorStreamEvent, { type: "done" }> => e.type === "done")!;
}

/** A confirmed wish about building websites, for which no course fits. */
async function wantsWebsites(user: AuthResponse) {
  const id = (
    (await call(user, "POST", "/v1/mentor/conversations", { scope: "plan" })).json().conversation as MentorConversation
  ).id;
  await turn(user, id, { text: "I want to learn how to build a website" });
  await turn(user, id, {
    text: "Design and build pages (frontend)",
    answer: { choices: ["Design and build pages (frontend)"] },
  });
  await turn(user, id, { text: "2", answer: { scale: 2 } });
  return (await turn(user, id, { text: "Yes, that fits.", answer: { confirm: true } })).wish!;
}

const orderDeps = () => ({
  sql: ctx.services.sql,
  keys: ctx.services.personKeys,
  kms: ctx.services.kms,
  config: { ...loadConfig(), stripe: undefined },
  log: { error: () => {} },
});
const accountOf = async (user: AuthResponse) =>
  (await ctx.services.sql<{ accountId: string }[]>`select account_id from users where id = ${user.user.id}`)[0]!
    .accountId;
const notices = async (who: AuthResponse) =>
  (await call(who, "GET", "/v1/companion/notices")).json().notices as CompanionNotice[];

/** A learner of the platform's own (an account learning here as an outsider), with a confirmed wish. */
async function platformLearner(pro: boolean) {
  const owner = await signup(ctx.app);
  await offerAiToLearners(ctx.app, owner);
  const learner = await addUser(ctx.app, owner, "student");
  const wish = await wantsWebsites(learner);
  await ctx.services.sql`update users set external = true where id = ${learner.user.id}`;
  const account = await accountOf(learner);
  if (pro) await ctx.services.sql`insert into platform_plans (account_id) values (${account}) on conflict do nothing`;
  return { owner, learner, wish, account, tenantId: owner.user.tenantId };
}

describe("courses on request from the companion (ADR 0148)", () => {
  it("orders for members of an organisation at it, within its limit a month (ADR 0166)", async () => {
    const owner = await signup(ctx.app);
    await offerAiToLearners(ctx.app, owner);
    const member = await addUser(ctx.app, owner, "student");
    const wish = await wantsWebsites(member);
    // Not while the organisation doesn't offer courses on request.
    expect((await call(member, "GET", "/v1/companion/offer")).json()).toMatchObject({
      pay: "none",
      reason: "organisation",
    });
    expect((await call(member, "POST", "/v1/companion/orders", { wishId: wish.id, size: "medium" })).json().error).toBe(
      "requests_off",
    );

    const settings = { requests: true, costCap: 2, hardCap: 4, downloads: false, perPersonMonth: 1 };
    const set = await call(owner, "PUT", "/v1/admin/course-requests", settings);
    expect(set.json().settings, set.body).toEqual(settings);
    expect((await call(member, "GET", "/v1/companion/offer")).json()).toMatchObject({
      pay: "organisation",
      reason: null,
      month: { left: 1, limit: 1 },
    });

    // The organisation pays: no points, no money; the run is the person's at the organisation, on its budget, the brief sealed.
    const placed = await call(member, "POST", "/v1/companion/orders", { wishId: wish.id, size: "short" });
    expect(placed.statusCode, placed.body).toBe(201);
    expect(placed.json().checkoutUrl).toBeNull();
    const [order] = (await call(member, "GET", "/v1/companion/orders")).json().orders as CourseOrderView[];
    expect(order).toMatchObject({ pay: "organisation", status: "started", points: null, amountCents: null });
    // The course factory's order job (ADR 0251): the organisation's topic, on its budget (the hard cap), the brief sealed.
    const [job] = await ctx.services.sql<
      {
        tenantId: string;
        ownerUserId: string;
        ownerAccountId: string | null;
        costCapEur: string;
        sealedBrief: Buffer | null;
        state: object;
      }[]
    >`
      select t.tenant_id, j.owner_user_id, j.owner_account_id, j.cost_cap_eur, j.sealed_brief, j.state from kit_jobs j join kit_topics t on t.id = j.topic_id where j.id = ${order!.kitJobId}
    `;
    expect(job).toMatchObject({
      tenantId: owner.user.tenantId,
      ownerUserId: member.user.id,
      ownerAccountId: null,
      costCapEur: "4.00",
    });
    expect(job!.sealedBrief).toBeTruthy();
    expect(JSON.stringify(job!.state)).not.toContain("frontend");

    // One a month: the companion offers no more, and ordering directly counts the same.
    expect((await call(member, "GET", "/v1/companion/offer")).json()).toMatchObject({
      pay: "none",
      reason: "month_limit",
      month: { left: 0, limit: 1 },
    });
    const again = await call(member, "POST", "/v1/me/kit-orders", {
      title: "Another course",
      language: "en",
      size: "short",
    });
    expect(again.statusCode).toBe(429);
    expect(again.json().error).toBe("month_limit");
    // Without a limit, again.
    await call(owner, "PUT", "/v1/admin/course-requests", { ...settings, perPersonMonth: null });
    expect((await call(member, "GET", "/v1/companion/offer")).json()).toMatchObject({
      pay: "organisation",
      month: null,
    });

    // The factory's news about the order at the organisation become the person's notices.
    await onOrderJobChanged(orderDeps(), {
      jobId: order!.kitJobId!,
      status: "cancelled",
      courseId: null,
      title: "Websites",
    });
    expect((await notices(member)).map((n) => n.kind)).toContain("course_failed");
  });

  it("lets Pro order in course points and starts the person's own run, the brief sealed", async () => {
    const f = await platformLearner(true);
    const offer = (await call(f.learner, "GET", "/v1/companion/offer")).json() as CourseOfferView;
    // Prices from Platform → Pricing (ADR 0227): Pro's points, and money at its discount when they don't reach.
    expect(offer).toMatchObject({
      pay: "points",
      balance: 40,
      discountPercent: 20,
      money: false,
      sizes: [
        { size: "short", points: 10, listCents: 1000, cents: 800 },
        { size: "medium", points: 20, listCents: 2000, cents: 1600 },
        { size: "long", points: 40, listCents: 3000, cents: 2400 },
      ],
    });

    const placed = await call(f.learner, "POST", "/v1/companion/orders", { wishId: f.wish.id, size: "medium" });
    expect(placed.statusCode, placed.body).toBe(201);
    expect(placed.json().checkoutUrl).toBeNull();
    expect(await balanceOf(ctx.services.sql, f.account)).toBe(20);
    const [order] = (await call(f.learner, "GET", "/v1/companion/orders")).json().orders as CourseOrderView[];
    expect(order).toMatchObject({
      status: "started",
      pay: "points",
      points: 20,
      size: "medium",
      topic: "I want to learn how to build a website",
    });
    // Paid with Pro's points it is part of Pro, no contract of its own: no withdrawal button at it.
    expect(order!.withdrawableUntil).toBeNull();

    // The order job is the person's (ADR 0251); what they said about themselves is sealed, not in its open state.
    const [job] = await ctx.services.sql<
      {
        ownerAccountId: string;
        sealed: boolean;
        state: { order: Record<string, unknown> };
        costCapEur: number;
        workPath: string;
      }[]
    >`
      select j.owner_account_id, j.sealed_brief is not null as sealed, j.state, j.cost_cap_eur::float8 as cost_cap_eur, t.work_path
      from kit_jobs j join kit_topics t on t.id = j.topic_id where j.id = ${order!.kitJobId}
    `;
    expect(job).toMatchObject({ ownerAccountId: f.account, sealed: true, costCapEur: 8, workPath: "public" });
    expect(job!.state.order).toMatchObject({ level: "beginner", size: "medium" });

    // One course per wish at a time; not more points than there are.
    expect(
      (await call(f.learner, "POST", "/v1/companion/orders", { wishId: f.wish.id, size: "short" })).json().error,
    ).toBe("order_open");
  });

  it("turns the factory's news into notices, and gives the points back when the course can't be made", async () => {
    const f = await platformLearner(true);
    await call(f.learner, "POST", "/v1/companion/orders", { wishId: f.wish.id, size: "medium" });
    const [order] = (await call(f.learner, "GET", "/v1/companion/orders")).json().orders as CourseOrderView[];
    const event = { jobId: order!.kitJobId!, courseId: null, title: "Websites" };

    await onOrderJobChanged(orderDeps(), { ...event, status: "failed" });
    expect(await balanceOf(ctx.services.sql, f.account)).toBe(40);
    const [after] = (await call(f.learner, "GET", "/v1/companion/orders")).json().orders as CourseOrderView[];
    expect(after!.status).toBe("failed");
    expect((await notices(f.learner)).map((n) => n.kind)).toContain("course_failed");
    // Only the person hears of it.
    expect(await notices(f.owner)).toEqual([]);
  });

  it("gives Pro its points per billing month, none in a trial, and no money order without payments (ADR 0227)", async () => {
    const f = await platformLearner(false);
    const sub = (status: string, periodEnd: string) => ctx.services.sql`
      insert into premium_subscriptions (account_id, interval, amount_cents, currency, status, period_end, terms_url, terms_accepted_at)
      values (${f.account}, 'month', 2000, 'eur', ${status}, now() + ${periodEnd}::interval, 'https://academy.example.test/terms', now())`;
    const lots = () => ctx.services.sql<{ total: number; ends: boolean }[]>`
      select points_total as total, expires_at > now() as ends
      from course_point_lots where account_id = ${f.account} and source = 'pro_month'`;
    // A trial has Pro's functions, but no points.
    await sub("trialing", "10 days");
    expect((await call(f.learner, "GET", "/v1/companion/offer")).json()).toMatchObject({ pay: "points", balance: 0 });
    expect(await lots()).toEqual([]);
    // Paying: the points run to the end of the billing month, not of the calendar month, and come once.
    await ctx.services.sql`update premium_subscriptions set status = 'active' where account_id = ${f.account}`;
    expect((await call(f.learner, "GET", "/v1/companion/offer")).json()).toMatchObject({ balance: 40 });
    await call(f.learner, "GET", "/v1/companion/offer");
    const [lot] = await lots();
    expect(await lots()).toHaveLength(1);
    expect(lot).toMatchObject({ total: 40, ends: true });
    const [same] = await ctx.services.sql<{ ok: boolean }[]>`
      select bool_and(abs(extract(epoch from l.expires_at - s.period_end)) < 0.01) as ok from course_point_lots l join premium_subscriptions s on s.account_id = l.account_id where l.account_id = ${f.account}`;
    expect(same!.ok).toBe(true);
    // A yearly plan gets its points month by month.
    const g = await platformLearner(false);
    await ctx.services.sql`
      insert into premium_subscriptions (account_id, interval, amount_cents, currency, status, period_end, terms_url, terms_accepted_at)
      values (${g.account}, 'year', 20000, 'eur', 'active', now() + interval '200 days', 'https://academy.example.test/terms', now())`;
    expect((await call(g.learner, "GET", "/v1/companion/offer")).json()).toMatchObject({ balance: 40 });
    const [yearly] = await ctx.services.sql<{ left: number }[]>`
      select extract(epoch from expires_at - now())::int / 86400 as left from course_point_lots where account_id = ${g.account}`;
    expect(yearly!.left).toBeLessThanOrEqual(31);

    // Paying with money at the discount needs the platform's payments, which this test has none of.
    expect(
      (await call(g.learner, "POST", "/v1/companion/orders", { wishId: g.wish.id, size: "long" })).statusCode,
    ).toBe(201);
    expect(
      (
        await call(f.learner, "POST", "/v1/companion/orders", {
          wishId: f.wish.id,
          size: "long",
          pay: "money",
          waiver: true,
          waiverAcknowledged: true,
        })
      ).json().error,
    ).toBe("orders_unavailable");
  });

  it("marks a single purchase paid from the platform's Stripe event and starts it", async () => {
    const f = await platformLearner(false);
    const [o] = await withTenant(
      ctx.services.sql,
      { tenantId: f.tenantId, userId: f.learner.user.id },
      (tx) => tx<{ id: string }[]>`
      insert into course_orders (account_id, tenant_id, user_id, wish_id, size, pay, amount_cents, currency, waiver_at, checkout_id)
      values (${f.account}, ${f.tenantId}, ${f.learner.user.id}, ${f.wish.id}, 'short', 'money', 499, 'eur', now(), ${`cs_test_${f.wish.id}`}) returning id
    `,
    );
    const event = (type: string, extra: Record<string, unknown> = {}) =>
      ({
        id: `evt_${type}`,
        type,
        data: { object: { id: `cs_test_${f.wish.id}`, metadata: { academy_course_order: o!.id }, ...extra } },
      }) as unknown as StripeEvent;
    // Another organisation's account doesn't count; the platform's does.
    expect(
      await applyCompanionEvent(ctx.services.sql, event("checkout.session.completed", { payment_status: "paid" }), {
        tenantId: f.tenantId,
      }),
    ).toBeNull();
    expect(
      await applyCompanionEvent(
        ctx.services.sql,
        event("checkout.session.completed", { payment_status: "paid", payment_intent: "pi_test" }),
        "server",
      ),
    ).toBe("course order");
    // The minute's sweep on two API processes at once: one job for the order.
    const started = await Promise.all([startPaidOrders(orderDeps()), startPaidOrders(orderDeps())]);
    expect(started[0]! + started[1]!).toBeGreaterThanOrEqual(1);
    const [order] = (await call(f.learner, "GET", "/v1/companion/orders")).json().orders as CourseOrderView[];
    expect(order).toMatchObject({ status: "started", pay: "money", amountCents: 499 });
    expect(await ctx.services.sql`select id from kit_jobs where owner_account_id = ${f.account}`).toHaveLength(1);
  });

  it("counts a Checkout of 0 (a voucher for all of it) as paid (ADR 0222)", async () => {
    const f = await platformLearner(false);
    const [o] = await withTenant(
      ctx.services.sql,
      { tenantId: f.tenantId, userId: f.learner.user.id },
      (tx) => tx<{ id: string }[]>`
      insert into course_orders (account_id, tenant_id, user_id, wish_id, size, pay, amount_cents, currency, waiver_at, checkout_id)
      values (${f.account}, ${f.tenantId}, ${f.learner.user.id}, ${f.wish.id}, 'short', 'money', 499, 'eur', now(), ${`cs_zero_${f.wish.id}`}) returning id
    `,
    );
    const event = {
      id: "evt_zero",
      type: "checkout.session.completed",
      data: {
        object: {
          id: `cs_zero_${f.wish.id}`,
          payment_status: "no_payment_required",
          metadata: { academy_course_order: o!.id },
        },
      },
    } as unknown as StripeEvent;
    expect(await applyCompanionEvent(ctx.services.sql, event, "server")).toBe("course order");
    const [row] = await ctx.services.sql<{ status: string }[]>`select status from course_orders where id = ${o!.id}`;
    expect(row!.status).toBe("paid");
  });
});
