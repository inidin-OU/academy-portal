import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import {
  bearer,
  catalogLearner,
  createTestApp,
  platformAccountSession,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import { registeredRoutes } from "../src/http/route-inventory.js";
import { OPEN_ROUTES, openRouteOf } from "../src/http/public-routes.js";
import { routeKey } from "../src/modules/mcp/coverage.js";
import { MEDIA_COOKIE, MEDIA_COOKIE_PATHS, MEDIA_SESSION_SECONDS } from "../src/auth/media-session.js";
import { assetPrefix } from "../src/media/pipeline.js";
import { signMediaToken } from "../src/media/tokens.js";

/**
 * Everything in the portal needs signing in (ADR 0337): every route
 * of the API answers 401 without a session, unless src/http/public-routes.ts keeps it open with its
 * reason. A new route without sign-in fails here until it is listed there. Pictures, films and
 * downloads need the session too: the bearer token or the media cookie, besides their signed token.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const ID = "00000000-0000-4000-8000-000000000001";
const concrete = (url: string) => url.replace(/:[A-Za-z0-9_]+/g, ID).replace(/\*/g, "x");

/** The media cookie the API set, as a Cookie header. */
const cookieFrom = (setCookie: string | string[] | undefined) => {
  const first = [setCookie ?? []].flat()[0]!;
  return first.split(";")[0]!;
};

async function mediaSession(app: FastifyInstance, token: string) {
  const res = await app.inject({ method: "POST", url: "/v1/media-session", headers: bearer(token) });
  expect(res.statusCode).toBe(200);
  return { res, cookie: cookieFrom(res.headers["set-cookie"]) };
}

describe("every route without a session (ADR 0337)", () => {
  it("answers 401, unless it is one of the open routes", async () => {
    const open: string[] = [];
    for (const r of registeredRoutes) {
      if (openRouteOf(r.method, r.url)) continue;
      // A WebSocket that turns away a plain request with 401 (its credential in the upgrade) needs no entry either.
      const res = await ctx.app.inject({
        method: r.method as "GET",
        url: concrete(r.url),
        ...(["POST", "PUT", "PATCH"].includes(r.method) ? { payload: {} } : {}),
      });
      if (res.statusCode !== 401)
        open.push(
          `${r.method} ${r.url} answered ${res.statusCode}${r.websocket ? " (a WebSocket: list it as a socket if its first frame signs in)" : ""}`,
        );
    }
    expect(open).toEqual([]);
  }, 600_000);

  it("keeps the list of open routes current: each is registered, once", () => {
    const registered = new Set(registeredRoutes.map((r) => routeKey(r.method, r.url)));
    expect(OPEN_ROUTES.filter((r) => !registered.has(r.key)).map((r) => r.key)).toEqual([]);
    expect(OPEN_ROUTES.length).toBe(new Set(OPEN_ROUTES.map((r) => r.key)).size);
    // Every WebSocket left open is listed as one.
    expect(
      OPEN_ROUTES.filter((r) => r.kind === "socket")
        .map((r) => r.key)
        .sort(),
    ).toEqual(
      registeredRoutes
        .filter((r) => r.websocket && openRouteOf(r.method, r.url))
        .map((r) => routeKey(r.method, r.url))
        .sort(),
    );
  });

  it("closes an open WebSocket that doesn't sign in with its first frame", async () => {
    for (const r of OPEN_ROUTES.filter((x) => x.kind === "socket")) {
      const url = r.key.split(" ")[1]!.replace(/\{\}/g, ID);
      const ws = await ctx.app.injectWS(url);
      const closed = new Promise<number>((resolve) => ws.on("close", (code: number) => resolve(code)));
      ws.send(JSON.stringify({ op: "subscribe", topic: "x" }));
      const code = await closed;
      expect([1008, 4400, 4401, 4404], `${url} closed with ${code}`).toContain(code);
    }
  }, 60_000);

  it("keeps the organisations' pages and the catalogue for signed-in people; the way in stays open", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const learner = await platformAccountSession(ctx);
    for (const url of [
      `/v1/public/orgs/${owner.slug}`,
      "/v1/public/platform",
      "/v1/public/courses",
      "/v1/public/organisations",
      `/v1/public/orgs/${owner.slug}/course-offers`,
      "/v1/pricing",
    ]) {
      expect((await ctx.app.inject({ method: "GET", url })).statusCode, url).toBe(401);
      expect((await ctx.app.inject({ method: "GET", url, headers: bearer(learner.token) })).statusCode, url).toBe(200);
    }
    // What the sign-in page needs.
    expect((await ctx.app.inject({ method: "GET", url: `/v1/public/orgs/${owner.slug}/sign-in` })).statusCode).toBe(
      200,
    );
    expect((await ctx.app.inject({ method: "GET", url: "/v1/auth/methods" })).statusCode).toBe(200);
  });
});

describe("the media cookie (ADR 0337)", () => {
  async function film(tenantId: string) {
    const asset = randomUUID();
    await ctx.services.store.put(`${assetPrefix(tenantId, asset)}/hls/master.m3u8`, Buffer.from("#EXTM3U\n"));
    return `/v1/media/${signMediaToken(ctx.config.keys.media, asset, tenantId)}/hls/master.m3u8`;
  }

  it("plays a film with the token and the session (bearer or cookie), never with the token alone", async () => {
    const owner = await signup(ctx.app);
    const url = await film(owner.user.tenantId!);
    expect((await ctx.app.inject({ method: "GET", url })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: "GET", url, headers: bearer(owner.token) })).statusCode).toBe(200);

    const { res, cookie } = await mediaSession(ctx.app, owner.token);
    const set = [res.headers["set-cookie"] ?? []].flat();
    // One cookie per media path, httpOnly, Secure, SameSite=Strict, an hour at most.
    expect(set.map((c) => /Path=([^;]+)/.exec(c)![1]).sort()).toEqual([...MEDIA_COOKIE_PATHS].sort());
    for (const c of set) {
      expect(c).toMatch(new RegExp(`^${MEDIA_COOKIE}=[A-Za-z0-9_-]{43}; `));
      expect(c).toContain("HttpOnly");
      expect(c).toContain("Secure");
      expect(c).toContain("SameSite=Strict");
      expect(Number(/Max-Age=(\d+)/.exec(c)![1])).toBeLessThanOrEqual(MEDIA_SESSION_SECONDS);
    }
    expect((await ctx.app.inject({ method: "GET", url, headers: { cookie } })).statusCode).toBe(200);
    // The cookie without the token opens nothing.
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: url.replace(/media\/[^/]+/, "media/forged.token"),
          headers: { cookie },
        })
      ).statusCode,
    ).toBe(403);
    // A made-up cookie is no session.
    expect(
      (await ctx.app.inject({ method: "GET", url, headers: { cookie: `${MEDIA_COOKIE}=${"a".repeat(43)}` } }))
        .statusCode,
    ).toBe(401);

    // Signing out closes it at once: the browser sends the cookie there too, as it has that path.
    expect(MEDIA_COOKIE_PATHS).toContain("/v1/media-session");
    const out = await ctx.app.inject({ method: "DELETE", url: "/v1/media-session", headers: { cookie } });
    expect(out.statusCode).toBe(200);
    expect([out.headers["set-cookie"] ?? []].flat().every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect((await ctx.app.inject({ method: "GET", url, headers: { cookie } })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: "DELETE", url: "/v1/media-session" })).statusCode).toBe(401);
  });

  it("ends with the session: signing out everywhere ends the cookie too", async () => {
    // A free learner booked at the organisation: its films are theirs to see (ADR 0337).
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const email = `${randomUUID().slice(0, 8)}@signed-in.test`;
    await catalogLearner(ctx, owner.slug, { email });
    const learner = await platformAccountSession(ctx, { email });
    const url = await film(owner.user.tenantId!);
    const { cookie } = await mediaSession(ctx.app, learner.token);
    expect((await ctx.app.inject({ method: "GET", url, headers: { cookie } })).statusCode).toBe(200);
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/me/sign-out-everywhere", headers: bearer(learner.token) }))
        .statusCode,
    ).toBe(204);
    expect((await ctx.app.inject({ method: "GET", url, headers: { cookie } })).statusCode).toBe(401);
  });

  it("covers, profile photos and downloads need the session as well", async () => {
    const owner = await signup(ctx.app);
    const path = `${owner.user.tenantId}/${randomUUID()}/${"c".repeat(16)}.png`;
    await ctx.services.store.put(`covers/${path}`, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect((await ctx.app.inject({ method: "GET", url: `/v1/covers/${path}` })).statusCode).toBe(401);
    const { cookie } = await mediaSession(ctx.app, owner.token);
    const ok = await ctx.app.inject({ method: "GET", url: `/v1/covers/${path}`, headers: { cookie } });
    expect(ok.statusCode).toBe(200);
    // Kept by the browser only, never by a shared cache.
    expect(ok.headers["cache-control"]).toMatch(/^private/);
  });
});
