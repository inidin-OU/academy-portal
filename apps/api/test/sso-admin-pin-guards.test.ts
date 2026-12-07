/**
 * Pinning tests for the guards in front of every route of modules/sso/routes.ts: the route list, the three steps
 * of the shared `admins` preHandler (a session, manageOrg in the token, the administrator role in the database),
 * the no-store header on every reply, and an organisation's connections staying out of other organisations' reach.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { registeredRoutes } from "../src/http/route-inventory.js";
import { addUser } from "./helpers.js";
import {
  DOMAIN_NOT_FOUND,
  NOT_FOUND,
  domainName,
  outcome,
  refused,
  routeCases,
  ssoPinKit,
  type Owner,
  type RouteCase,
} from "./sso-admin-pin-kit.js";

const k = ssoPinKit();
let owner: Owner, connectionId: string, domain: string;
beforeAll(async () => {
  owner = await k.owner();
  connectionId = (await k.connect(owner.token, { enforce: false })).id;
  domain = domainName();
  await k.prove(owner.token, connectionId, domain);
  await k.switchOn(owner.token, connectionId);
}, 60_000);

const send = (r: RouteCase, token?: string) => k.call(r.method, r.url, token, r.payload);
/** Every route's outcome for one session (or none). */
const outcomes = async (token?: string) => {
  const all = [];
  for (const r of routeCases(connectionId, domain))
    all.push({ route: `${r.method} ${r.route}`, ...outcome(await send(r, token)) });
  return all;
};
const each = (body: ReturnType<typeof refused>) =>
  routeCases(connectionId, domain).map((r) => ({ route: `${r.method} ${r.route}`, ...body }));
/** What the refused requests must have left alone: the audit entries, the switches, the domain and its claim. */
const untouched = async () => ({
  audits: (await k.audits(owner.user.tenantId)).length,
  switches: await k.switches(connectionId),
  domains: await k.domainRows(connectionId),
  claim: await k.claim(domain),
  connections: Number(
    (await k.ctx().services.sql`select count(*) from sso_connections where tenant_id = ${owner.user.tenantId}`)[0]!
      .count,
  ),
});

describe("the routes", () => {
  it("registers eleven routes in this order, and the GET answers HEAD too", () => {
    const mine = registeredRoutes
      .filter((r) => r.url.startsWith("/v1/admin/sso") && !r.url.endsWith("/test"))
      .map((r) => `${r.method} ${r.url}`);
    expect(mine).toEqual(routeCases("x", "y").map((r) => `${r.method} ${r.route}`));
    expect(mine).toHaveLength(11);
    expect(k.ctx().app.hasRoute({ method: "HEAD", url: "/v1/admin/sso" })).toBe(true);
  });

  it("refuses every route without a session, with no-store", async () => {
    expect(await outcomes()).toEqual(each(refused(401, "unauthenticated", "missing or invalid token")));
    const head = await k.call("HEAD", "/v1/admin/sso");
    expect({ status: head.statusCode, cache: head.headers["cache-control"] }).toEqual({
      status: 401,
      cache: "no-store",
    });
  });

  it("answers the owner's own read with no-store", async () => {
    const res = await k.call("GET", "/v1/admin/sso", owner.token);
    expect({ status: res.statusCode, cache: res.headers["cache-control"] }).toEqual({ status: 200, cache: "no-store" });
  });
});

describe("the administrators' preHandler", () => {
  it("refuses members whose token holds no manageOrg on every route", async () => {
    const before = await untouched();
    for (const role of ["student", "trainer"] as const) {
      const member = await addUser(k.ctx().app, owner, role);
      expect(await outcomes(member.token)).toEqual(each(refused(403, "forbidden", "insufficient permissions")));
    }
    expect(await untouched()).toEqual(before);
  });

  it("refuses an administrator the database no longer holds as one, though the token still says so", async () => {
    const before = await untouched();
    const changes = {
      demoted: (id: string) => k.ctx().services.sql`update users set roles = array['student'] where id = ${id}`,
      external: (id: string) => k.ctx().services.sql`update users set external = true where id = ${id}`,
    };
    for (const change of Object.values(changes)) {
      const admin = await addUser(k.ctx().app, owner, "org_admin");
      expect((await k.call("GET", "/v1/admin/sso", admin.token)).statusCode).toBe(200);
      await change(admin.user.id);
      expect(await outcomes(admin.token)).toEqual(each(refused(403, "forbidden", "insufficient permissions")));
    }
    expect(await untouched()).toEqual(before);
  });

  it("refuses a suspended administrator already at the session check", async () => {
    const before = await untouched();
    const admin = await addUser(k.ctx().app, owner, "org_admin");
    await k.ctx().services.sql`update users set suspended_at = now() where id = ${admin.user.id}`;
    expect(await outcomes(admin.token)).toEqual(
      each(refused(401, "unauthenticated", "this account is no longer active")),
    );
    expect(await untouched()).toEqual(before);
  });

  it("reads the roles anew on every request: the same token works again once they are back", async () => {
    const admin = await addUser(k.ctx().app, owner, "org_admin");
    await k.ctx().services.sql`update users set roles = array['student'] where id = ${admin.user.id}`;
    expect((await k.call("GET", "/v1/admin/sso", admin.token)).statusCode).toBe(403);
    await k.ctx().services.sql`update users set roles = array['org_admin'] where id = ${admin.user.id}`;
    const res = await k.call("GET", "/v1/admin/sso", admin.token);
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("another organisation", () => {
  it("sees none of the connections and reaches none of them", async () => {
    const before = await untouched();
    const other = await k.owner();
    const listed = await k.call("GET", "/v1/admin/sso", other.token);
    expect(listed.json().connections).toEqual([]);
    const reached = [];
    for (const r of routeCases(connectionId, domain).filter((r) => r.url.includes(connectionId)))
      reached.push({ route: `${r.method} ${r.route}`, ...outcome(await send(r, other.token)) });
    const notFound = refused(404, "not_found", NOT_FOUND);
    expect(reached).toEqual([
      { route: "PATCH /v1/admin/sso/connections/:id", ...notFound },
      { route: "DELETE /v1/admin/sso/connections/:id", ...notFound },
      { route: "POST /v1/admin/sso/connections/:id/activate", ...notFound },
      { route: "POST /v1/admin/sso/connections/:id/deactivate", ...notFound },
      { route: "PUT /v1/admin/sso/connections/:id/directory", ...notFound },
      { route: "DELETE /v1/admin/sso/connections/:id/directory", ...notFound },
      { route: "POST /v1/admin/sso/connections/:id/domains", ...notFound },
      {
        route: "POST /v1/admin/sso/connections/:id/domains/:domain/verify",
        ...refused(404, "not_found", DOMAIN_NOT_FOUND),
      },
      { route: "DELETE /v1/admin/sso/connections/:id/domains/:domain", ...notFound },
    ]);
    expect(await untouched()).toEqual(before);
    expect(await k.audits(other.user.tenantId)).toEqual([]);
  });

  it("is told the same as about a connection that does not exist", async () => {
    const res = await k.call("PATCH", `/v1/admin/sso/connections/${randomUUID()}`, owner.token, { name: "Nobody" });
    expect(outcome(res)).toEqual(refused(404, "not_found", NOT_FOUND));
  });
});
