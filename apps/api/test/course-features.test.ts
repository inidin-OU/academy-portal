import { createPublicCourseTestApp } from "./public-fixtures.js";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  CourseFeaturesView,
  CourseOfferView,
  CourseOrderView,
  MentorConversation,
  MentorStreamEvent,
  SendMentorMessageRequest,
} from "@academy/contracts";
import { addUser, bearer, offerAiToLearners, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { balanceOf, onOrderJobChanged } from "../src/companion/orders.js";
import { featureReady, featuresDue, giveFeatureBack } from "../src/companion/features.js";

/** Course features bought with points or money (ADR 0437). */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createPublicCourseTestApp();
  // Offered: the catalogue starts unpublished; the test publishes it as the console would.
  await ctx.services.sql`update course_features set published = true`;
}, 60_000);
afterAll(async () => {
  await ctx.services.sql`update course_features set published = false`;
  await ctx.close();
});

const sql = () => ctx.services.sql;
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
  sql: sql(),
  keys: ctx.services.personKeys,
  kms: ctx.services.kms,
  config: { ...loadConfig(), stripe: undefined },
  log: { error: () => {} },
});

/** A learner of the platform's own, with Pro or without, and a confirmed wish. */
async function platformLearner(pro: boolean) {
  const owner = await signup(ctx.app);
  await offerAiToLearners(ctx.app, owner);
  const learner = await addUser(ctx.app, owner, "student");
  const wish = await wantsWebsites(learner);
  await sql()`update users set external = true where id = ${learner.user.id}`;
  const accountId = (
    await sql()<{ accountId: string }[]>`select account_id from users where id = ${learner.user.id}`
  )[0]!.accountId;
  if (pro) await sql()`insert into platform_plans (account_id) values (${accountId}) on conflict do nothing`;
  return { owner, learner, wish, account: accountId, tenantId: owner.user.tenantId };
}

/** The course the factory made for an order: the person's own. */
async function madeCourse(f: Awaited<ReturnType<typeof platformLearner>>, kitJobId: string) {
  const [course] = await sql()<{ id: string }[]>`
    insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id) values (${f.tenantId}, ${`own-${randomUUID().slice(0, 8)}`}, 'Websites', '', ${f.learner.user.id}, ${f.account}) returning id`;
  await onOrderJobChanged(orderDeps(), { jobId: kitJobId, status: "done", courseId: course!.id, title: "Websites" });
  return course!.id;
}

describe("course features (ADR 0437)", () => {
  it("offers features with a course, paid in points each on its own, and they follow the course", async () => {
    const f = await platformLearner(true);
    const offer = (await call(f.learner, "GET", "/v1/companion/offer")).json() as CourseOfferView;
    const audio = offer.features.find((x) => x.key === "audio_narrated")!;
    // The build plan's start values: 3 / 5 / 9 points; Pro's money price at its discount.
    expect(audio.sizes).toEqual([
      { size: "short", points: 3, listCents: 200, cents: 160 },
      { size: "medium", points: 5, listCents: 400, cents: 320 },
      { size: "long", points: 9, listCents: 600, cents: 480 },
    ]);

    const placed = await call(f.learner, "POST", "/v1/companion/orders", {
      wishId: f.wish.id,
      size: "medium",
      features: ["audio_narrated", "read_aloud"],
    });
    expect(placed.statusCode, placed.body).toBe(201);
    // The course 20, the audio version 5, read aloud 3.
    expect(await balanceOf(sql(), f.account)).toBe(40 - 20 - 5 - 3);
    const [order] = (await call(f.learner, "GET", "/v1/companion/orders")).json().orders as CourseOrderView[];
    expect(order!.features).toEqual([
      { key: "audio_narrated", status: "ordered" },
      { key: "read_aloud", status: "ordered" },
    ]);
    // Each feature is a spend of its own, so one can go back alone.
    const spends = await sql()<
      { points: number; grant: boolean }[]
    >`select points, grant_id is not null as grant from course_point_spends where order_id = ${order!.id} order by points`;
    expect(spends).toEqual([
      { points: 3, grant: true },
      { points: 5, grant: true },
      { points: 20, grant: false },
    ]);

    // Nothing is made before the course exists; once it does, its features name it.
    expect((await featuresDue(sql(), 500)).some((d) => d.courseId === null)).toBe(false);
    const courseId = await madeCourse(f, order!.kitJobId!);
    const due = (await featuresDue(sql(), 500))
      .filter((d) => d.courseId === courseId)
      .map((d) => d.feature)
      .sort();
    expect(due).toEqual(["audio_narrated", "read_aloud"]);

    // The course page: what it has, and what can be added.
    const view = (await call(f.learner, "GET", `/v1/me/courses/${courseId}/features`)).json() as CourseFeaturesView;
    expect(view).toMatchObject({ courseId, size: "medium", pay: "points", balance: 12, discountPercent: 20 });
    expect(view.features.map((x) => [x.key, x.status])).toEqual([
      ["read_aloud", "ordered"],
      ["audio_narrated", "ordered"],
      ["audio_dialog", null],
    ]);

    // Added later, for points; never twice.
    const more = await call(f.learner, "POST", `/v1/me/courses/${courseId}/features`, { features: ["audio_dialog"] });
    expect(more.statusCode, more.body).toBe(201);
    expect(more.json().checkoutUrl).toBeNull();
    expect(await balanceOf(sql(), f.account)).toBe(12 - 8);
    expect(
      (await call(f.learner, "POST", `/v1/me/courses/${courseId}/features`, { features: ["audio_dialog"] })).json()
        .error,
    ).toBe("feature_owned");
    // Not enough points and no payments set up: refused, nothing taken.
    expect(
      (await call(f.learner, "POST", `/v1/me/courses/${courseId}/features`, { features: ["read_aloud"] })).json().error,
    ).toBe("feature_owned");

    // Made: ready for its owner. One that can't be made goes back alone, the course stays.
    expect(await featureReady(sql(), courseId, "audio_narrated")).toBe(1);
    const [dialog] = await sql()<
      { id: string }[]
    >`select id from course_feature_grants where course_id = ${courseId} and feature = 'audio_dialog'`;
    await giveFeatureBack(orderDeps(), dialog!.id);
    expect(await balanceOf(sql(), f.account)).toBe(12);
    const after = (await call(f.learner, "GET", `/v1/me/courses/${courseId}/features`)).json() as CourseFeaturesView;
    expect(after.features.map((x) => [x.key, x.status])).toEqual([
      ["read_aloud", "ordered"],
      ["audio_narrated", "ready"],
      ["audio_dialog", "failed"],
    ]);
    // A failed one can be bought again.
    expect(
      (await call(f.learner, "POST", `/v1/me/courses/${courseId}/features`, { features: ["audio_dialog"] })).statusCode,
    ).toBe(201);
  });

  it("gives the features back with the course when it can't be made", async () => {
    const f = await platformLearner(true);
    await call(f.learner, "POST", "/v1/companion/orders", {
      wishId: f.wish.id,
      size: "short",
      features: ["audio_narrated"],
    });
    expect(await balanceOf(sql(), f.account)).toBe(40 - 10 - 3);
    const [order] = (await call(f.learner, "GET", "/v1/companion/orders")).json().orders as CourseOrderView[];
    await onOrderJobChanged(orderDeps(), {
      jobId: order!.kitJobId!,
      status: "failed",
      courseId: null,
      title: "Websites",
    });
    expect(await balanceOf(sql(), f.account)).toBe(40);
    const [again] = (await call(f.learner, "GET", "/v1/companion/orders")).json().orders as CourseOrderView[];
    expect(again!.features).toEqual([{ key: "audio_narrated", status: "returned" }]);
  });

  it("sells no features for an organisation's courses, and none for someone else's course", async () => {
    const owner = await signup(ctx.app);
    await offerAiToLearners(ctx.app, owner);
    const member = await addUser(ctx.app, owner, "student");
    const wish = await wantsWebsites(member);
    await call(owner, "PUT", "/v1/admin/course-requests", {
      requests: true,
      costCap: 2,
      hardCap: 4,
      downloads: false,
      perPersonMonth: null,
    });
    const offer = (await call(member, "GET", "/v1/companion/offer")).json() as CourseOfferView;
    expect(offer).toMatchObject({ pay: "organisation", features: [] });
    const placed = await call(member, "POST", "/v1/companion/orders", {
      wishId: wish.id,
      size: "short",
      features: ["audio_narrated"],
    });
    expect(placed.json().error).toBe("feature_unavailable");

    const f = await platformLearner(true);
    const [course] = await sql()<{ id: string }[]>`
      insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id) values (${f.tenantId}, ${`own-${randomUUID().slice(0, 8)}`}, 'Theirs', '', ${f.learner.user.id}, ${f.account}) returning id`;
    expect((await call(member, "GET", `/v1/me/courses/${course!.id}/features`)).statusCode).toBe(404);
    expect(
      (await call(member, "POST", `/v1/me/courses/${course!.id}/features`, { features: ["read_aloud"] })).statusCode,
    ).toBe(404);
  });

  it("asks for both statements before features are bought with money", async () => {
    const f = await platformLearner(false);
    const [course] = await sql()<{ id: string }[]>`
      insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id) values (${f.tenantId}, ${`own-${randomUUID().slice(0, 8)}`}, 'Mine', '', ${f.learner.user.id}, ${f.account}) returning id`;
    // Without Pro, points or Stripe: nothing to pay with here.
    const view = (await call(f.learner, "GET", `/v1/me/courses/${course!.id}/features`)).json() as CourseFeaturesView;
    expect(view.pay).toBe("none");
    expect(
      (await call(f.learner, "POST", `/v1/me/courses/${course!.id}/features`, { features: ["read_aloud"] })).json()
        .error,
    ).toBe("orders_unavailable");
  });

  it("redeems a free voucher of points once, for the days it names", async () => {
    const f = await platformLearner(false);
    const code = `PTS-${randomUUID().slice(0, 6).toUpperCase()}`;
    await sql()`insert into platform_vouchers (code, applies_to, points, points_days) values (${code}, 'points', 12, 30)`;
    // At 0 points and without Stripe nothing can be bought, but the voucher still
    // redeems (the features panel offers it whatever the balance and says why nothing can be paid).
    const [first] = await sql()<{ id: string }[]>`
      insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id) values (${f.tenantId}, ${`own-${randomUUID().slice(0, 8)}`}, 'First', '', ${f.learner.user.id}, ${f.account}) returning id`;
    expect(await balanceOf(sql(), f.account)).toBe(0);
    expect((await call(f.learner, "GET", `/v1/me/courses/${first!.id}/features`)).json()).toMatchObject({
      pay: "none",
      money: false,
      balance: null,
    });
    const res = await call(f.learner, "POST", "/v1/me/points/voucher", { code });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().points).toBe(12);
    expect(Math.round((new Date(res.json().expiresAt).getTime() - Date.now()) / 86_400_000)).toBe(30);
    expect(await balanceOf(sql(), f.account)).toBe(12);
    expect((await call(f.learner, "POST", "/v1/me/points/voucher", { code })).json().error).toBe("voucher_redeemed");
    // A voucher of money off isn't one of points.
    const off = `OFF-${randomUUID().slice(0, 6).toUpperCase()}`;
    await sql()`insert into platform_vouchers (code, percent_off) values (${off}, 10)`;
    expect((await call(f.learner, "POST", "/v1/me/points/voucher", { code: off })).json().error).toBe(
      "voucher_not_for_this",
    );
    // With points from the voucher, the learner without Pro pays a feature in points.
    const [course] = await sql()<{ id: string }[]>`
      insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id) values (${f.tenantId}, ${`own-${randomUUID().slice(0, 8)}`}, 'Mine', '', ${f.learner.user.id}, ${f.account}) returning id`;
    const view = (await call(f.learner, "GET", `/v1/me/courses/${course!.id}/features`)).json() as CourseFeaturesView;
    expect(view).toMatchObject({ pay: "points", balance: 12, discountPercent: null });
    expect(
      (await call(f.learner, "POST", `/v1/me/courses/${course!.id}/features`, { features: ["audio_narrated"] }))
        .statusCode,
    ).toBe(201);
    expect(await balanceOf(sql(), f.account)).toBe(12 - 5);
  });
});
