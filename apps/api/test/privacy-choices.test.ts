import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, PrivacyChoicesView } from "@academy/contracts";
import type { Claims } from "../src/auth/plugin.js";
import { PRIVATE_NO_STORE, privateByDefault } from "../src/http/cache-control.js";
import { bearer, createTestApp, platformAccountSession, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let owner: AuthResponse;
let learner: AuthResponse;

beforeAll(async () => {
  ctx = await createTestApp();
  owner = await signup(ctx.app);
  learner = await platformAccountSession(ctx);
}, 60_000);
afterAll(async () => {
  await ctx.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

describe("privacy choices (ADR 0292)", () => {
  for (const [who, session] of [
    ["an organisation's person", () => owner],
    ["a platform account", () => learner],
  ] as const) {
    it(`keeps ${who}'s "always allow" for a video provider until withdrawn`, async () => {
      const u = session();
      expect((await call(u, "GET", "/v1/me/privacy-choices")).json()).toEqual({
        embeds: {},
        voiceNotices: {},
        voiceNoticeVersions: {},
        notices: {},
      });

      const allowed = await call(u, "PUT", "/v1/me/privacy-choices/embeds/youtube", { allowed: true });
      expect(allowed.statusCode, allowed.body).toBe(200);
      const view = allowed.json() as PrivacyChoicesView;
      expect(Object.keys(view.embeds)).toEqual(["youtube"]);
      expect(Date.parse(view.embeds.youtube!)).toBeGreaterThan(Date.now() - 60_000);
      await call(u, "PUT", "/v1/me/privacy-choices/embeds/vimeo", { allowed: true });
      expect(Object.keys((await call(u, "GET", "/v1/me/privacy-choices")).json().embeds).sort()).toEqual([
        "vimeo",
        "youtube",
      ]);

      const withdrawn = await call(u, "PUT", "/v1/me/privacy-choices/embeds/youtube", { allowed: false });
      expect(withdrawn.json()).toMatchObject({ embeds: { vimeo: expect.any(String) } });
      expect(withdrawn.json().embeds.youtube).toBeUndefined();
      await call(u, "PUT", "/v1/me/privacy-choices/embeds/vimeo", { allowed: false });
      expect((await call(u, "GET", "/v1/me/privacy-choices")).json()).toEqual({
        embeds: {},
        voiceNotices: {},
        voiceNoticeVersions: {},
        notices: {},
      });
    });

    it(`records once when ${who} saw the notice before speaking`, async () => {
      const u = session();
      const first = await call(u, "POST", "/v1/me/privacy-choices/voice-notice", { vendors: ["openai", "liveavatar"] });
      expect(first.statusCode, first.body).toBe(200);
      const seen = (first.json() as PrivacyChoicesView).voiceNotices;
      expect(Object.keys(seen).sort()).toEqual(["liveavatar", "openai"]);
      // Seen again later: the first time stays.
      const again = (
        await call(u, "POST", "/v1/me/privacy-choices/voice-notice", { vendors: ["openai", "mistral"] })
      ).json() as PrivacyChoicesView;
      expect(again.voiceNotices.openai).toBe(seen.openai);
      expect(Object.keys(again.voiceNotices).sort()).toEqual(["liveavatar", "mistral", "openai"]);
    });

    it(`remembers on the server that ${who} put the companion's note on sensitive data away (ADR 0318)`, async () => {
      const u = session();
      expect((await call(u, "GET", "/v1/me/privacy-choices")).json().notices).toEqual({});
      const away = await call(u, "POST", "/v1/me/privacy-choices/notices/companion_sensitive_data");
      expect(away.statusCode, away.body).toBe(200);
      const at = (away.json() as PrivacyChoicesView).notices.companion_sensitive_data!;
      expect(Date.parse(at)).toBeGreaterThan(Date.now() - 60_000);
      // On every device (it is read back from the server), and the first time stays.
      expect((await call(u, "GET", "/v1/me/privacy-choices")).json().notices).toEqual({ companion_sensitive_data: at });
      expect(
        (await call(u, "POST", "/v1/me/privacy-choices/notices/companion_sensitive_data")).json().notices
          .companion_sensitive_data,
      ).toBe(at);
    });
  }

  it("knows only its own notices, put away by the person themselves", async () => {
    expect((await call(owner, "POST", "/v1/me/privacy-choices/notices/anything_else")).statusCode).toBe(404);
    const {
      exp: _exp,
      iat: _iat,
      ...claims
    } = ctx.app.jwt.decode<Claims & { exp?: number; iat?: number }>(owner.token)!;
    const agent = { token: ctx.app.jwt.sign({ ...claims, via: "access_token" }, { expiresIn: "5m" }) } as AuthResponse;
    expect((await call(agent, "POST", "/v1/me/privacy-choices/notices/companion_sensitive_data")).statusCode).toBe(403);
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/me/privacy-choices/notices/companion_sensitive_data" }))
        .statusCode,
    ).toBe(401);
    // Someone else's stays theirs.
    const other = await signup(ctx.app);
    await call(owner, "POST", "/v1/me/privacy-choices/notices/companion_sensitive_data");
    expect((await call(other, "GET", "/v1/me/privacy-choices")).json().notices).toEqual({});
  });

  it("refuses providers it doesn't know and keeps the choices apart per person", async () => {
    expect((await call(owner, "PUT", "/v1/me/privacy-choices/embeds/tiktok", { allowed: true })).statusCode).toBe(404);
    expect((await call(owner, "PUT", "/v1/me/privacy-choices/embeds/youtube", { allowed: "yes" })).statusCode).toBe(
      400,
    );
    expect(
      (await call(owner, "POST", "/v1/me/privacy-choices/voice-notice", { vendors: ["somebody"] })).statusCode,
    ).toBe(400);
    expect((await call(owner, "POST", "/v1/me/privacy-choices/voice-notice", { vendors: [] })).statusCode).toBe(400);
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me/privacy-choices" })).statusCode).toBe(401);

    // An agent with an access token (minted in-process as the MCP server does) never chooses for the person.
    const {
      exp: _exp,
      iat: _iat,
      ...claims
    } = ctx.app.jwt.decode<Claims & { exp?: number; iat?: number }>(owner.token)!;
    const agent = { token: ctx.app.jwt.sign({ ...claims, via: "access_token" }, { expiresIn: "5m" }) } as AuthResponse;
    expect((await call(agent, "PUT", "/v1/me/privacy-choices/embeds/youtube", { allowed: true })).statusCode).toBe(403);
    expect((await call(agent, "POST", "/v1/me/privacy-choices/voice-notice", { vendors: ["openai"] })).statusCode).toBe(
      403,
    );
    expect((await call(agent, "GET", "/v1/me/privacy-choices")).statusCode).toBe(200);

    const other = await signup(ctx.app);
    await call(owner, "PUT", "/v1/me/privacy-choices/embeds/youtube", { allowed: true });
    expect((await call(other, "GET", "/v1/me/privacy-choices")).json().embeds).toEqual({});
  });
});

describe("caching of answers (ADR 0292)", () => {
  it("keeps signed-in answers out of the browser cache, and leaves public ones as they are", async () => {
    const mine = await call(owner, "GET", "/v1/me/privacy-choices");
    expect(mine.headers["cache-control"]).toBe(PRIVATE_NO_STORE);
    const failed = await call(owner, "PUT", "/v1/me/privacy-choices/embeds/tiktok", { allowed: true });
    expect(failed.headers["cache-control"]).toBe(PRIVATE_NO_STORE);
    const legal = await ctx.app.inject({ method: "GET", url: "/v1/legal" });
    expect(legal.statusCode, legal.body).toBe(200);
    expect(legal.headers["cache-control"]).not.toBe(PRIVATE_NO_STORE);
  });

  it("keeps the caching a route sets itself", async () => {
    const app = Fastify();
    app.addHook("onSend", async (req, reply, payload) => (privateByDefault(req, reply), payload));
    app.get("/own", async (_req, reply) =>
      reply.header("cache-control", "public, max-age=31536000, immutable").send("x"),
    );
    app.get("/plain", async () => ({ ok: true }));
    const headers = { authorization: "Bearer x" };
    expect((await app.inject({ url: "/own", headers })).headers["cache-control"]).toBe(
      "public, max-age=31536000, immutable",
    );
    expect((await app.inject({ url: "/plain", headers })).headers["cache-control"]).toBe(PRIVATE_NO_STORE);
    expect((await app.inject({ url: "/plain" })).headers["cache-control"]).toBeUndefined();
    await app.close();
  });
});
