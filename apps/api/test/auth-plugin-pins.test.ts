// Pins the auth plugin (auth/plugin.ts) as it is before its session checks and route checks become steps of their
// own: each refusal with its status and body, their order, the access-token path, and sessionStillValid.
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { authPlugin, type Claims } from "../src/auth/plugin.js";
import { fixedPurposeKey } from "../src/crypto/purpose-keys.js";

const member: Claims = { sub: "u1", tid: "T1", roles: ["student"], name: "n", email: "e@x", cid: "here" };
const appClaims = (c: Partial<Claims>): Claims => ({ ...member, app: true, scp: ["learn:read"], ...c });

/** Stub options: each answer depends on a marker in the claims, the token or the address. */
const options = (lms: boolean) => ({
  key: fixedPurposeKey("session", "x".repeat(40)),
  ttl: "1h",
  revokedBefore: async (c: Claims) => (c.sub === "revoked" ? 9_999_999_999 : c.sub === "old" ? 1 : null),
  wrongCell: (cid: string | undefined) => (cid === "other" ? { error: "misdirected", cell: "other" } : null),
  adminPaused: async (c: Claims) => c.sub === "paused",
  scopeOf: (method: string, url: string, client: "app" | "agent") =>
    url.includes("noscope")
      ? (undefined as never)
      : client === "app" || method === "GET"
        ? ("learn:read" as const)
        : ("learn:write" as const),
  accessToken: async (token: string, _req: unknown, scheme: "dpop" | "bearer") => {
    if (token.includes("null")) return null;
    if (token.includes("421")) return { status: 421, body: { error: "elsewhere" }, headers: { "x-cell": "c2" } };
    if (token.includes("agent")) return { claims: { ...member, scp: ["learn:read" as const] } };
    if (token.includes("appro")) return { claims: { ...appClaims({ ro: true }), scheme } as Claims };
    return { claims: { ...appClaims({}), scheme } as Claims };
  },
  companionClaims: async (c: Claims) =>
    c.kind === "account"
      ? c.sub === "nocomp"
        ? null
        : { ...c, tid: "HOME" }
      : c.sub === "free"
        ? { ...c, tid: "HOME2" }
        : null,
  lmsGuestAllows: lms ? async (req: { url: string }) => req.url.includes("lmsok") : undefined,
});

async function build(lms = true) {
  const app = Fastify();
  await app.register(authPlugin, options(lms));
  const show = async (req: { user: Claims; pausedRoles: unknown; companionAt: unknown }) => ({
    user: req.user,
    paused: req.pausedRoles,
    at: req.companionAt,
  });
  const guards = { "/a": "authenticate", "/acc": "authenticateAccount", "/comp": "authenticateCompanion" } as const;
  for (const [base, guard] of Object.entries(guards))
    for (const url of [base, `${base}/lmsok`, `${base}/noscope`])
      app.route({ method: ["GET", "POST"], url, preHandler: [app[guard]], handler: show });
  await app.ready();
  return app;
}

let app: FastifyInstance, noLms: FastifyInstance;
beforeAll(async () => {
  [app, noLms] = await Promise.all([build(), build(false)]);
});
afterAll(async () => {
  await Promise.all([app.close(), noLms.close()]);
});

const jwt = (c: object, o: object = {}) => `Bearer ${app.jwt.sign(c as Claims, o)}`;
const send = (method: "GET" | "POST", url: string, authorization?: string, on = app) =>
  on.inject({ method, url, headers: authorization ? { authorization } : {} });
const unauthenticated = { error: "unauthenticated", message: "missing or invalid token" };
const noOrganisation = { error: "no_organisation", message: "switch to an organisation first" };
const lmsGuest = {
  error: "lms_guest",
  message: "a sign-in from a learning platform opens only the course it launched",
};
const useMcp = {
  error: "use_mcp",
  message:
    "access tokens of AI agents work on the MCP endpoint (/v1/mcp); only the learning app calls the API directly",
};
const scope = (s: string) => ({
  error: "insufficient_scope",
  message: `this connection was not allowed ${s}; connect the agent again and allow it`,
});

describe("the auth plugin (pins)", () => {
  it("refuses a missing, foreign or bad token, a session JWT as DPoP and a handle without the web origin", async () => {
    const bad = jwt(member).slice(0, -3) + "abc";
    for (const auth of [undefined, "Bearer nope", "Basic abc", bad, `DPoP ${app.jwt.sign(member)}`, "Bearer cs.1"])
      for (const url of ["/a", "/acc", "/comp"]) {
        const res = await send("GET", url, auth);
        expect([res.statusCode, res.json()], `${auth} ${url}`).toEqual([401, unauthenticated]);
      }
    const expired = await send(
      "GET",
      "/a",
      jwt({ ...member, iat: Math.floor(Date.now() / 1000) - 7200 }, { expiresIn: 1 }),
    );
    expect([expired.statusCode, expired.json()]).toEqual([401, unauthenticated]);
  });

  it("answers another cell with 421 before a revocation, and a revoked session with 401", async () => {
    const elsewhere = await send("POST", "/acc", jwt({ ...member, sub: "revoked", cid: "other" }));
    expect([elsewhere.statusCode, elsewhere.json()]).toEqual([421, { error: "misdirected", cell: "other" }]);
    const revoked = await send("GET", "/acc", jwt({ ...member, sub: "revoked", ro: true }));
    expect([revoked.statusCode, revoked.json()]).toEqual([
      401,
      { error: "unauthenticated", message: "this account is no longer active" },
    ]);
    expect((await send("GET", "/a", jwt({ ...member, sub: "old" }))).statusCode).toBe(200);
  });

  it("checks read-only, then the LMS guest, then the scopes", async () => {
    const ro = jwt({ ...member, ro: true, lms: { course: "c" }, scp: ["learn:read"] });
    expect((await send("GET", "/a/lmsok", ro)).statusCode).toBe(200);
    expect((await send("POST", "/a", ro)).json()).toEqual({
      error: "read_only",
      message: "this access token may only read",
    });
    const lms = jwt({ ...member, lms: { course: "c" }, scp: ["learn:read"] });
    expect((await send("GET", "/acc", lms)).json()).toEqual(lmsGuest);
    expect((await send("POST", "/a/lmsok", lms)).json()).toEqual(scope("learn:write"));
    const noScp = await send("GET", "/a/lmsok", jwt({ ...member, lms: { course: "c" } }), noLms);
    expect([noScp.statusCode, noScp.json()]).toEqual([403, lmsGuest]);
    const read = jwt({ ...member, scp: ["learn:read"] });
    expect((await send("GET", "/a/noscope", read)).json()).toEqual(scope("this"));
    expect((await send("POST", "/comp", read)).statusCode).toBe(403);
    expect((await send("POST", "/a", jwt({ ...member, scp: ["mcp"] }))).statusCode).toBe(200);
    // The learning app's own scope list is asked with client "app": here learn:read for any method.
    expect((await send("POST", "/a", jwt({ ...member, scp: ["learn:read"], app: true }))).statusCode).toBe(200);
  });

  it("takes an access token of the learning app only, and passes its scheme on", async () => {
    expect((await send("GET", "/a", "Bearer acad_null")).json()).toEqual(unauthenticated);
    const moved = await send("GET", "/a", "Bearer acad_421");
    expect([moved.statusCode, moved.json(), moved.headers["x-cell"]]).toEqual([421, { error: "elsewhere" }, "c2"]);
    expect((await send("GET", "/acc", "Bearer acad_agent")).json()).toEqual(useMcp);
    const viaDpop = await send("POST", "/a", "dpop acad_app");
    expect(viaDpop.statusCode).toBe(200);
    expect(viaDpop.json().user).toMatchObject({ scheme: "dpop", via: "access_token", app: true });
    expect((await send("GET", "/comp", "Bearer acad_app")).json().user).toMatchObject({ scheme: "bearer" });
    expect((await send("POST", "/a", "Bearer acad_appro")).json()).toEqual({
      error: "read_only",
      message: "this access token may only read",
    });
  });

  it("lets each guard place the session: organisation, account, companion record, paused duties", async () => {
    const account = jwt({ ...member, tid: "", kind: "account", acc: "a1" });
    expect((await send("GET", "/a", account)).json()).toEqual(noOrganisation);
    expect((await send("GET", "/acc", account)).json().user).toMatchObject({ tid: "", kind: "account" });
    expect((await send("GET", "/comp", account)).json().user).toMatchObject({ tid: "HOME", kind: "account" });
    const nocomp = jwt({ ...member, sub: "nocomp", tid: "", kind: "account" });
    expect((await send("POST", "/comp", nocomp)).json()).toEqual(noOrganisation);
    expect((await send("GET", "/comp", jwt({ ...member, tid: "" }))).json()).toEqual(noOrganisation);
    const free = (await send("GET", "/comp", jwt({ ...member, sub: "free" }))).json();
    expect([free.user.tid, free.at.tid]).toEqual(["HOME2", "T1"]);
    const paused = jwt({ ...member, sub: "paused", roles: ["org_admin", "trainer"] });
    expect((await send("GET", "/a", paused)).json()).toMatchObject({
      user: { roles: ["trainer"] },
      paused: ["org_admin", "trainer"],
    });
    expect((await send("GET", "/acc", paused)).json()).toMatchObject({
      user: { roles: ["org_admin", "trainer"] },
      paused: null,
    });
  });

  it("holds a session as valid while it is unexpired, of this cell and not revoked", async () => {
    const now = Math.floor(Date.now() / 1000);
    const valid = (c: Partial<Claims> & { iat?: number; exp?: number }) => app.sessionStillValid({ ...member, ...c });
    expect(await valid({ iat: now })).toBe(true);
    expect(await valid({ iat: now, exp: now - 1 })).toBe(false);
    expect(await valid({ iat: now, cid: "other" })).toBe(false);
    expect(await valid({ iat: now, sub: "revoked" })).toBe(false);
    expect(await valid({ iat: now, sub: "revoked", via: "access_token" })).toBe(true);
    // Revoked at 1: a session signed after it holds; one without iat counts as signed at 0.
    expect(await valid({ iat: now, sub: "old" })).toBe(true);
    expect(await valid({ sub: "old" })).toBe(false);
  });
});
