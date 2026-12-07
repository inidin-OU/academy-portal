import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkedLaunch } from "../src/modules/lms-guests/links.js";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  platformAccountSession,
  signup,
  type TestContext,
} from "./helpers.js";

/**
 * Linking one's own Academy account to a foreign LMS (ADR 0429, point 8): the guest gets a code, the
 * account holder enters it; a later launch asks "is this you?" and opens as the membership only on yes.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (token: string, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const deps = () => ({
  sql: ctx.services.sql,
  redis: ctx.services.redis,
  mailer: ctx.services.mailer,
  config: ctx.config,
  issue: (c: Parameters<typeof ctx.app.jwt.sign>[0]) => ctx.app.jwt.sign(c),
});

async function setup() {
  const owner = await signup(ctx.app);
  const { course } = await draftCourse(ctx.app, owner.token, "A course from the LMS");
  expect((await call(owner.token, "POST", `/v1/courses/${course.id}/publish`)).statusCode).toBeLessThan(300);
  const guestRow = await addUser(ctx.app, owner, "student");
  const name = `agent-${guestRow.user.id.slice(0, 8)}`;
  await ctx.services
    .sql`insert into cmi5_actors (tenant_id, home_page, name, user_id) values (${owner.user.tenantId}, 'https://lms.example', ${name}, ${guestRow.user.id})`;
  const guest = ctx.app.jwt.sign({
    sub: guestRow.user.id,
    tid: owner.user.tenantId,
    roles: ["student"],
    name: "LMS learner",
    email: guestRow.user.email,
    lms: { course: course.id },
  });
  return { owner, course, guestRow, guest };
}

const status = (id: string) =>
  ctx.app.inject({ method: "POST", url: `/v1/lms/link-requests/${encodeURIComponent(id)}/status`, payload: {} });
const redeem = async (ticket: string) =>
  (await ctx.app.inject({ method: "POST", url: "/v1/launch/redeem", payload: { ticket } })).json().token as string;

describe("linking an Academy account to a learning platform", () => {
  it("links with the guest's code, asks on every later launch, opens as the membership only on yes", async () => {
    const { owner, course, guestRow, guest } = await setup();
    const account = await platformAccountSession(ctx);

    const { code } = (await call(guest, "POST", "/v1/lms/link-code")).json();
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    // A guest can't link anything itself.
    expect((await call(guest, "POST", "/v1/me/lms-links", { code })).statusCode).toBe(403);
    expect((await call(account.token, "POST", "/v1/me/lms-links", { code })).statusCode).toBe(201);
    // A code works once.
    expect((await call(account.token, "POST", "/v1/me/lms-links", { code })).statusCode).toBe(404);

    const launch = {
      tenantId: owner.user.tenantId,
      guestUserId: guestRow.user.id,
      guestToken: guest,
      courseId: course.id,
      next: `/lms/${course.id}`,
      launchPage: "/lms/confirm",
    };
    const url = await linkedLaunch(deps(), launch);
    expect(url).toContain("/lms/confirm#request=");
    const id = new URLSearchParams(new URL(url!).hash.slice(1)).get("request")!;
    expect((await status(id)).json().state).toBe("pending");
    const listed = (await call(account.token, "GET", "/v1/me/lms-links")).json();
    expect(listed.links).toHaveLength(1);
    expect(listed.requests.map((r: { id: string }) => r.id)).toEqual([id]);

    expect(
      (
        await call(account.token, "POST", `/v1/me/lms-link-requests/${encodeURIComponent(id)}`, { answer: "yes" })
      ).json().state,
    ).toBe("yes");
    const done = (await status(id)).json();
    expect(done.state).toBe("yes");
    const member = await redeem(done.ticket);
    const me = (await call(member, "GET", "/v1/me")).json().user;
    expect(me.id).not.toBe(guestRow.user.id);
    expect((await call(member, "GET", `/v1/courses/${course.id}`)).statusCode).toBe(200);
    // Still the launched course only.
    expect((await call(member, "GET", "/v1/inbox")).json().error).toBe("lms_guest");
  });

  it("blocks the link on no, and the launch goes on as a guest", async () => {
    const { owner, course, guestRow, guest } = await setup();
    const account = await platformAccountSession(ctx);
    const { code } = (await call(guest, "POST", "/v1/lms/link-code")).json();
    expect((await call(account.token, "POST", "/v1/me/lms-links", { code })).statusCode).toBe(201);
    const launch = {
      tenantId: owner.user.tenantId,
      guestUserId: guestRow.user.id,
      guestToken: guest,
      courseId: course.id,
      next: `/lms/${course.id}`,
      launchPage: "/lms/confirm",
    };

    const id = new URLSearchParams(new URL((await linkedLaunch(deps(), launch))!).hash.slice(1)).get("request")!;
    expect(
      (await call(account.token, "POST", `/v1/me/lms-link-requests/${encodeURIComponent(id)}`, { answer: "no" })).json()
        .state,
    ).toBe("no");
    const done = (await status(id)).json();
    expect(done.state).toBe("no");
    expect(await redeem(done.ticket)).toBe(guest);
    // Blocked: the next launch asks nobody.
    expect(await linkedLaunch(deps(), launch)).toBeNull();
    expect((await call(account.token, "GET", "/v1/me/lms-links")).json().links[0].status).toBe("blocked");
  });

  it("never links someone with duties in the organisation", async () => {
    const { owner, guest } = await setup();
    const { code } = (await call(guest, "POST", "/v1/lms/link-code")).json();
    // The organisation's own global administrator.
    expect((await call(owner.token, "POST", "/v1/me/lms-links", { code })).json().error).toBe("lti_privileged");
  });
});
