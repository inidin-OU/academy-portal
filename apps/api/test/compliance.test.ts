import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

const login = async (slug: string, email: string) =>
  await ctx.app.inject({ method: "POST", url: "/v1/auth/dev-login", payload: { tenantSlug: slug, email } });

describe("audit log", () => {
  it("records security actions in a hash chain that detects tampering", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    expect((await call(owner, "PATCH", `/v1/users/${learner.user.id}`, { roles: ["trainer"] })).json()).toMatchObject({
      changed: true,
    });

    const entries = (await call(owner, "GET", "/v1/admin/audit")).json().entries;
    // Every sign-in is on the record too (ADR 0431); the rest in order.
    expect(entries.some((e: { action: string }) => e.action === "user.signed_in")).toBe(true);
    expect(entries.map((e: { action: string }) => e.action).filter((a: string) => a !== "user.signed_in")).toEqual([
      "user.role_changed",
      "user.invited",
      "contract.accepted",
      "contract.accepted",
      "organisation.audience_confirmed",
      "tenant.created",
    ]);
    expect(entries[0]).toMatchObject({
      actorId: owner.user.id,
      actorName: "Owner",
      target: `user:${learner.user.id}`,
      details: { from: "student", to: "trainer" },
    });
    expect(JSON.stringify(entries)).not.toContain(learner.user.email);
    expect((await call(owner, "GET", "/v1/admin/audit/verify")).json().verification).toMatchObject({
      valid: true,
      entries: entries.length,
      brokenAt: null,
    });
    expect((await call(learner, "GET", "/v1/admin/audit")).statusCode).toBe(401); // role change revoked the old token

    // The application role cannot rewrite history.
    await expect(
      withTenant(
        ctx.services.sql,
        { tenantId: owner.user.tenantId },
        (tx) => tx`update audit_log set action = 'nothing' where seq = 2`,
      ),
    ).rejects.toMatchObject({ code: "42501" });
    // Someone with database access edits an entry: verification pinpoints it.
    await ctx.services
      .sql`update audit_log set details = '{"role":"owner"}' where tenant_id = ${owner.user.tenantId} and seq = 2`;
    expect((await call(owner, "GET", "/v1/admin/audit/verify")).json().verification).toMatchObject({
      valid: false,
      brokenAt: 2,
    });
  });

  it("applies a role change on next sign-in", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    await call(owner, "PATCH", `/v1/users/${learner.user.id}`, { roles: ["trainer", "mentor"] });
    expect((await call(learner, "GET", "/v1/me")).statusCode).toBe(401);
    await new Promise((r) => setTimeout(r, 1100)); // tokens are revoked per second of issue
    const fresh = (await login(owner.slug, learner.user.email)).json() as AuthResponse;
    expect(fresh.user.roles).toEqual(["trainer", "mentor"]);
    expect((await call(fresh, "POST", "/v1/courses", { title: "Now I can author", summary: "" })).statusCode).toBe(201);
    // The last administrator can't give the role up; a second one first.
    const lastAdmin = await call(owner, "PATCH", `/v1/users/${owner.user.id}`, { roles: ["student"] });
    expect(lastAdmin.statusCode).toBe(409);
    expect(lastAdmin.json().error).toBe("last_admin");
    expect((await call(fresh, "PATCH", `/v1/users/${owner.user.id}`, { roles: ["student"] })).statusCode).toBe(403);
  });
});

describe("data subject rights", () => {
  async function activeLearner() {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { course, lo } = await draftCourse(ctx.app, owner.token);
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    await call(learner, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true });
    const hub = (await call(learner, "POST", "/v1/hubs", { name: "Study group" })).json().hub;
    await call(learner, "POST", `/v1/hubs/${hub.id}/docs`, { kind: "doc", title: "Our notes" });
    return { owner, learner, course, lo, hub };
  }

  it("exports everything held about a person", async () => {
    const { learner, lo } = await activeLearner();
    const res = await call(learner, "GET", "/v1/me/export");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-disposition"]).toContain("attachment");
    const data = res.json();
    expect(data.profile).toMatchObject({ id: learner.user.id, email: learner.user.email });
    expect(data.learning.progress).toEqual([expect.objectContaining({ learningObjectId: lo.id, status: "completed" })]);
    expect(data.learning.xapiStatements[0].verb.id).toContain("completed");
    expect(data.collaboration.hubs).toEqual([expect.objectContaining({ name: "Study group", role: "owner" })]);
  });

  it("erases a person everywhere, keeps shared content, and ends their sessions", async () => {
    const { owner, learner, hub } = await activeLearner();
    const admin = await addUser(ctx.app, owner, "org_admin");
    expect((await call(admin, "DELETE", `/v1/admin/users/${admin.user.id}`)).statusCode).toBe(400);
    expect((await call(learner, "DELETE", `/v1/admin/users/${admin.user.id}`)).statusCode).toBe(403);

    await call(learner, "GET", "/v1/me/export");
    const res = await call(admin, "DELETE", `/v1/admin/users/${learner.user.id}`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().erasure.deleted).toMatchObject({ loProgress: 1, xapiStatements: 1, hubMembers: 1 });

    expect((await call(learner, "GET", "/v1/me")).statusCode).toBe(401);
    expect((await login(owner.slug, learner.user.email)).statusCode).toBe(401);
    const after = (await call(admin, "GET", `/v1/admin/users/${learner.user.id}/export`)).json();
    expect(after.profile).toMatchObject({ name: "Deleted user" });
    expect(JSON.stringify(after)).not.toContain(learner.user.email);
    expect(after.learning.progress).toEqual([]);
    // The hub and its document belong to the organisation and stay.
    const [doc] = await ctx.services.sql`select title from collab_docs where hub_id = ${hub.id}`;
    expect(doc).toMatchObject({ title: "Our notes" });
    // Personal data is gone from stored event payloads too.
    const [{ n }] = (await ctx.services.sql`
      select count(*)::int as n from outbox where tenant_id = ${owner.user.tenantId} and payload::text like ${`%${learner.user.email}%`}
    `) as unknown as [{ n: number }];
    expect(n).toBe(0);
    expect((await call(admin, "DELETE", `/v1/admin/users/${learner.user.id}`)).statusCode).toBe(409);

    const log = (await call(admin, "GET", "/v1/admin/audit")).json().entries;
    expect(log.map((e: { action: string }) => e.action).slice(0, 2)).toEqual(["data.exported", "user.erased"]);
    expect(log[1]).toMatchObject({ actorId: admin.user.id, target: `user:${learner.user.id}` });
    expect(
      log.find(
        (e: { action: string; actorId: string }) => e.action === "data.exported" && e.actorId === learner.user.id,
      ).actorName,
    ).toBe("Deleted user");
    expect((await call(admin, "GET", "/v1/admin/audit/verify")).json().verification).toMatchObject({
      valid: true,
      brokenAt: null,
    });
  });

  it("hardens responses", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/healthz" });
    expect(res.headers).toMatchObject({
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
    });
  });
});
