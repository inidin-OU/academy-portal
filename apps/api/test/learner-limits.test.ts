import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import type { AuthResponse } from "@academy/contracts";
import { bearer, createTestApp, publishOrganisation, signup, type TestContext } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

let ctx: TestContext;
let mailer: MemoryMailer;
beforeAll(async () => {
  ctx = await createTestApp();
  mailer = ctx.services.mailer as MemoryMailer;
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
const PASSWORD = "Learning for good 4!";

/** Someone with a platform account of their own, signed in without an organisation. */
async function platformAccount(domain = "example.com") {
  const email = `learner-${randomBytes(4).toString("hex")}@${domain}`;
  await call("POST", "/v1/accounts", undefined, { name: "Lea Lernt", email });
  const token = decodeURIComponent(/#token=([^\s"<]+)/.exec(mailer.last(email)!.text)![1]!);
  const session = (
    await call("POST", "/v1/accounts/confirm", undefined, { token, password: PASSWORD })
  ).json() as AuthResponse;
  return { email, session };
}

/** An organisation with a public catalog, and a learner who joined it from there (ADR 0023). */
async function catalogLearner(domain?: string) {
  const owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const { email, session } = await platformAccount(domain);
  const learner = (await call("POST", `/v1/public/orgs/${owner.slug}/join`, session.token)).json() as AuthResponse;
  expect(learner.kind).toBe("learner");
  return { owner, email, learner };
}

describe("learners from the catalog learn and see nothing else (ADR 0023)", () => {
  it("have no groups (hubs)", async () => {
    const { owner, email, learner } = await catalogLearner();
    expect((await call("POST", "/v1/hubs", learner.token, { name: "Mine" })).statusCode).toBe(403);
    const hub = (await call("POST", "/v1/hubs", owner.token, { name: "Staff room" })).json().hub as { id: string };
    // Adding by email finds the organisation's own people only.
    expect((await call("POST", `/v1/hubs/${hub.id}/members`, owner.token, { email })).json().error).toBe(
      "user_not_found",
    );
    // A membership from before opens nothing.
    await ctx.services
      .sql`insert into hub_members (tenant_id, hub_id, user_id, role) values (${owner.user.tenantId}, ${hub.id}, ${learner.user.id}, 'editor')`;
    expect((await call("GET", "/v1/hubs", learner.token)).json().hubs).toEqual([]);
    expect((await call("GET", `/v1/hubs/${hub.id}`, learner.token)).statusCode).toBe(404);
  });

  it("have no classes", async () => {
    const { owner, learner } = await catalogLearner();
    const klass = (await call("POST", "/v1/classes", owner.token, { name: "Class 1" })).json().class as { id: string };
    await ctx.services
      .sql`insert into class_members (tenant_id, class_id, user_id, role) values (${owner.user.tenantId}, ${klass.id}, ${learner.user.id}, 'learner')`;
    expect((await call("GET", "/v1/me/classes", learner.token)).json().classes).toEqual([]);
    expect((await call("GET", `/v1/me/classes/${klass.id}`, learner.token)).statusCode).toBe(404);
  });

  it("delete their own account where the organisation proved their email's domain", async () => {
    const domain = `${randomBytes(4).toString("hex")}.example.com`;
    const { owner, learner } = await catalogLearner(domain);
    const c = (
      await call("POST", "/v1/admin/sso/connections", owner.token, {
        provider: "microsoft",
        name: "Entra",
        directoryId: randomUUID(),
        clientId: "c",
        clientSecret: "secret-1234",
      })
    ).json().connection;
    await ctx.services.sql`update sso_connections set active = true where id = ${c.id}`;
    await ctx.services.sql`
      insert into sso_domains (tenant_id, connection_id, domain, token, verified_at) values (${owner.user.tenantId}, ${c.id}, ${domain}, 'proof', now())
    `;
    expect((await call("GET", "/v1/me/account", learner.token)).json().deletion).toEqual({ allowed: true });
  });
});
