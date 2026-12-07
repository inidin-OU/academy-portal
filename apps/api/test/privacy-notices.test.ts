import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type {
  AuthResponse,
  DataForOrganisationView,
  InvitationInfo,
  OrganisationTodosView,
  PrivacyNoticeView,
} from "@academy/contracts";
import { withTenant } from "../src/db/client.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  draftCourse,
  platformAccountSession,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext;
let owner: AuthResponse & { slug: string };
let course: { id: string };
const POLICY = "0b4a7bd2-1c1d-4f4e-9a2f-3c8e2d6a7b10";

const call = (u: AuthResponse | null, method: "GET" | "PATCH" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(u ? { headers: bearer(u.token) } : {}), ...(payload ? { payload } : {}) });

const question = (id: string) => ({
  id,
  prompt: `Question ${id}`,
  options: ["a", "b"].map((o) => ({ id: o, text: o })),
  correctOptionIds: ["a"],
  explanation: "a",
});

beforeAll(async () => {
  ctx = await createTestApp();
  owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const draft = await draftCourse(ctx.app, owner.token, "Erste Hilfe");
  for (const lo of [
    { type: "quiz", title: "Quiz", durationSeconds: 60, skillTags: [], content: { questions: [question("q1")] } },
    {
      type: "assignment",
      title: "Essay",
      durationSeconds: 600,
      skillTags: [],
      content: { instructions: "Write", allowText: true, allowFile: false },
    },
  ]) {
    const res = await call(owner, "POST", `/v1/modules/${draft.module.id}/learning-objects`, lo);
    expect(res.statusCode, res.body).toBe(201);
  }
  await call(owner, "POST", `/v1/courses/${draft.course.id}/publish`);
  await call(owner, "PATCH", `/v1/courses/${draft.course.id}/settings`, { listedPublicly: true });
  course = draft.course;
}, 120_000);
afterAll(async () => {
  await ctx.close();
});

const setPrivacy = async (value: string | null) => {
  const res = await call(owner, "PATCH", "/v1/admin/organisation", { legal: { privacy: value } });
  expect(res.statusCode, res.body).toBe(200);
};

describe("who is responsible, for the notices (ADR 0312)", () => {
  it("names the session's organisation with its privacy notice, or none yet; a platform session has none", async () => {
    await setPrivacy(null);
    const mine = (await call(owner, "GET", "/v1/me/privacy-notice")).json<PrivacyNoticeView>();
    expect(mine).toEqual({
      organisation: {
        name: `Org ${owner.slug}`,
        slug: owner.slug,
        privacy: null,
        listed: expect.any(Boolean),
        audience: "external",
      },
      external: false,
    });

    await setPrivacy(`https://app.termly.io/policy-viewer/policy.html?policyUUID=${POLICY}`);
    expect((await call(owner, "GET", "/v1/me/privacy-notice")).json<PrivacyNoticeView>().organisation?.privacy).toEqual(
      { termlyId: POLICY },
    );

    const learner = await catalogLearner(ctx, owner.slug);
    expect((await call(learner, "GET", "/v1/me/privacy-notice")).json<PrivacyNoticeView>()).toMatchObject({
      organisation: { slug: owner.slug },
      external: true,
    });

    const platform = await platformAccountSession(ctx);
    expect((await call(platform, "GET", "/v1/me/privacy-notice")).json<PrivacyNoticeView>()).toEqual({
      organisation: null,
      external: false,
    });
    expect((await call(null, "GET", "/v1/me/privacy-notice")).statusCode).toBe(401);
  });
});

describe("the administrators' to-do for a missing privacy notice (ADR 0312)", () => {
  it("appears while none is stored and goes once it is", async () => {
    await setPrivacy(null);
    // Its page is online, so the missing notice is also a missing text of the page (ADR 0485).
    expect((await call(owner, "GET", "/v1/admin/todos")).json<OrganisationTodosView>()).toEqual({
      todos: [{ kind: "privacy_notice_missing" }, { kind: "legal_texts_missing" }],
    });

    await setPrivacy("https://example.com/privacy");
    expect((await call(owner, "GET", "/v1/admin/todos")).json<OrganisationTodosView>()).toEqual({ todos: [] });

    // Another organisation's notice is its own matter.
    const other = await signup(ctx.app);
    expect((await call(other, "GET", "/v1/admin/todos")).json<OrganisationTodosView>().todos).toHaveLength(1);
    expect((await call(owner, "GET", "/v1/admin/todos")).json<OrganisationTodosView>().todos).toHaveLength(0);
  });

  it("is for administrators only", async () => {
    const teacher = await addUser(ctx.app, owner, "trainer");
    expect((await call(teacher, "GET", "/v1/admin/todos")).statusCode).toBe(403);
    const learner = await catalogLearner(ctx, owner.slug);
    expect((await call(learner, "GET", "/v1/admin/todos")).statusCode).toBe(403);
    expect((await call(await platformAccountSession(ctx), "GET", "/v1/admin/todos")).statusCode).toBe(403);
    expect((await call(null, "GET", "/v1/admin/todos")).statusCode).toBe(401);
  });
});

describe("what the organisation receives before joining (ADR 0312)", () => {
  const url = (query: string, slug = owner.slug) => `/v1/orgs/${slug}/learner-data?${query}`;

  it("lists what the course really holds, with the organisation's privacy notice, signed in only", async () => {
    await setPrivacy("https://example.com/privacy");
    const platform = await platformAccountSession(ctx);
    const res = await call(platform, "GET", url(`course=${course.id}`));
    expect(res.statusCode, res.body).toBe(200);
    const view = res.json<DataForOrganisationView>();
    expect(view.organisation).toEqual({
      name: `Org ${owner.slug}`,
      slug: owner.slug,
      privacy: { url: "https://example.com/privacy" },
      listed: true,
      audience: "external",
    });
    expect(view.for).toBe("course");
    // Free, no lab, no live session, no class, nothing passed on: those stay out.
    expect(view.shared).toEqual(["identity", "progress", "quizzes", "submissions", "certificate", "rating"]);
    expect((await call(null, "GET", url(`course=${course.id}`))).statusCode).toBe(401);
  });

  it("names the passing on when the organisation sends learning to its own systems", async () => {
    const other = await signup(ctx.app);
    await publishOrganisation(ctx.app, other);
    const { course: c } = await draftCourse(ctx.app, other.token, "Brandschutz");
    await call(other, "POST", `/v1/courses/${c.id}/publish`);
    await call(other, "PATCH", `/v1/courses/${c.id}/settings`, { listedPublicly: true });
    const platform = await platformAccountSession(ctx);
    const shared = async () =>
      (await call(platform, "GET", url(`course=${c.id}`, other.slug))).json<DataForOrganisationView>().shared;
    expect(await shared()).not.toContain("forwarding");
    const tenantId = other.user.tenantId;
    await withTenant(
      ctx.services.sql,
      { tenantId },
      (tx) => tx`
      insert into webhook_subscriptions (tenant_id, url, events, secret, secret_hint) values (${tenantId}, 'https://hooks.example.com/x', ${["certificate.issued"]}, 'sealed', 'whsec_…')`,
    );
    expect(await shared()).toContain("forwarding");
  });

  it("names mentoring while the organisation has an active mentor (ADR 0313)", async () => {
    const other = await signup(ctx.app);
    await publishOrganisation(ctx.app, other);
    const { course: c } = await draftCourse(ctx.app, other.token, "Mentored course");
    await call(other, "POST", `/v1/courses/${c.id}/publish`);
    await call(other, "PATCH", `/v1/courses/${c.id}/settings`, { listedPublicly: true });
    const platform = await platformAccountSession(ctx);
    const shared = async () =>
      (await call(platform, "GET", url(`course=${c.id}`, other.slug))).json<DataForOrganisationView>().shared;
    expect(await shared()).not.toContain("mentoring");
    const mentor = await addUser(ctx.app, other, "mentor");
    const tenantId = other.user.tenantId;
    await withTenant(
      ctx.services.sql,
      { tenantId },
      (tx) =>
        tx`insert into mentor_profiles (user_id, tenant_id, headline, active) values (${mentor.user.id}, ${tenantId}, 'Mentor', false)`,
    );
    expect(await shared()).not.toContain("mentoring");
    await withTenant(
      ctx.services.sql,
      { tenantId },
      (tx) => tx`update mentor_profiles set active = true where user_id = ${mentor.user.id}`,
    );
    expect(await shared()).toEqual(["identity", "progress", "mentoring", "certificate", "rating"]);
  });

  it("only for what the person may see: a listed course of this organisation, a class from inside", async () => {
    const platform = await platformAccountSession(ctx);
    const { course: hidden } = await draftCourse(ctx.app, owner.token, "Entwurf");
    expect((await call(platform, "GET", url(`course=${hidden.id}`))).statusCode).toBe(404);
    const other = await signup(ctx.app);
    await publishOrganisation(ctx.app, other);
    // Another organisation's course is not found under this one.
    expect((await call(platform, "GET", url(`course=${course.id}`, other.slug))).statusCode).toBe(404);
    expect((await call(platform, "GET", url(""))).statusCode).toBe(400);
    expect((await call(platform, "GET", url(`course=${course.id}&class=${course.id}`))).statusCode).toBe(400);

    const open = (await call(owner, "POST", "/v1/classes", { name: "Offen", access: "public" })).json().class;
    const internal = (await call(owner, "POST", "/v1/classes", { name: "Intern", access: "internal" })).json().class;
    // A class is seen from inside the organisation only.
    expect((await call(platform, "GET", url(`class=${open.id}`))).statusCode).toBe(404);
    const learner = await catalogLearner(ctx, owner.slug);
    const view = (await call(learner, "GET", url(`class=${open.id}`))).json<DataForOrganisationView>();
    expect(view).toMatchObject({ for: "class", shared: ["identity", "class"] });
    expect((await call(learner, "GET", url(`class=${internal.id}`))).statusCode).toBe(404);
  });
});

describe("the invitation names the organisation's privacy notice (ADR 0312)", () => {
  it("with its slug, or none yet", async () => {
    const mailer = ctx.services.mailer as MemoryMailer;
    const invite = async () => {
      const email = `invited-${randomBytes(3).toString("hex")}@${owner.slug}.test`;
      expect(
        (await call(owner, "POST", "/v1/users", { email, name: "Ina Invited", roles: ["student"] })).statusCode,
      ).toBe(201);
      const token = decodeURIComponent(/#token=([^\s"<]+)/.exec(mailer.last(email)!.text)![1]!);
      return (await call(null, "GET", `/v1/auth/invite?token=${encodeURIComponent(token)}`)).json<InvitationInfo>();
    };
    await setPrivacy("https://example.com/privacy");
    expect((await invite()).privacy).toEqual({
      slug: owner.slug,
      source: { url: "https://example.com/privacy" },
      html: null,
    });
    await setPrivacy(null);
    expect((await invite()).privacy).toEqual({ slug: owner.slug, source: null, html: null });
  });
});
