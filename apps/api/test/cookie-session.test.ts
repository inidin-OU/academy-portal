import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { cookieOf, cookieName, tokenBehind } from "../src/auth/cookie-session.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

/**
 * The web app's session in an httpOnly cookie (ADR 0371): a sign-in answer to the web app sets the
 * token as a cookie and gives a handle back; the API takes the cookie only with its handle and only
 * from the web app's own origins. A token is never in an answer to the web app.
 */
const WEB = "https://web.example";
let ctx: TestContext;
let mailer: MemoryMailer;
beforeAll(async () => {
  ctx = await createTestApp({ webUrl: WEB, corsOrigins: [WEB] });
  mailer = ctx.services.mailer as MemoryMailer;
});
afterAll(async () => {
  await ctx.close();
});

const PASSWORD = "Cookies keep 4 secrets!";
const hex = () => randomBytes(4).toString("hex");
const fromWeb = (slot: number) => ({ origin: WEB, "x-academy-slot": String(slot) });

/** A free learner with a password; the session as any client (no slot) gets it. */
async function learner() {
  const email = `cookie-${hex()}@example.com`;
  await ctx.app.inject({ method: "POST", url: "/v1/accounts", payload: { name: "Cora Cookie", email } });
  const token = decodeURIComponent(/#token=([^\s"<]+)/.exec(mailer.last(email)!.text)![1]!);
  const session = (
    await ctx.app.inject({ method: "POST", url: "/v1/accounts/confirm", payload: { token, password: PASSWORD } })
  ).json() as AuthResponse;
  return { email, session };
}

/** The Set-Cookie of a slot in an answer. */
const setCookie = (headers: Record<string, unknown>, slot: number) =>
  ([headers["set-cookie"]].flat().filter(Boolean) as string[]).find((c) => c.startsWith(`${cookieName(slot)}=`));

describe("the web app's session cookie", () => {
  it("is set at sign-in in place of the token, and opens the API only with its handle from the web app", async () => {
    const { email } = await learner();
    const signedIn = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/login",
      headers: fromWeb(2),
      payload: { email, password: PASSWORD },
    });
    expect(signedIn.statusCode, signedIn.body).toBe(200);
    const body = signedIn.json() as AuthResponse;
    expect(body.token).toBe("cs.2");
    expect(body.sessionAccount).toMatch(/^[0-9a-f-]{36}$/);
    expect(Date.parse(body.sessionExpiresAt!)).toBeGreaterThan(Date.now());
    // No token anywhere in the answer.
    expect(signedIn.body).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
    const cookie = setCookie(signedIn.headers, 2)!;
    expect(cookie).toMatch(/; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Strict$/);
    const jar = cookie.split(";")[0]!;

    const me = (headers: Record<string, string>) => ctx.app.inject({ method: "GET", url: "/v1/me/account", headers });
    expect((await me({ ...bearer("cs.2"), cookie: jar, origin: WEB })).statusCode).toBe(200);
    // Not without the cookie, not from another origin, not without an origin, not under another slot.
    expect((await me({ ...bearer("cs.2"), origin: WEB })).statusCode).toBe(401);
    expect((await me({ ...bearer("cs.2"), cookie: jar, origin: "https://evil.example" })).statusCode).toBe(401);
    expect((await me({ ...bearer("cs.2"), cookie: jar })).statusCode).toBe(401);
    expect((await me({ ...bearer("cs.3"), cookie: jar, origin: WEB })).statusCode).toBe(401);
    // The cookie alone opens nothing.
    expect((await me({ cookie: jar, origin: WEB })).statusCode).toBe(401);
  });

  it("leaves other clients' sessions as they are", async () => {
    const { email } = await learner();
    // No slot: an app, a script, a test.
    const plain = (
      await ctx.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password: PASSWORD } })
    ).json() as AuthResponse;
    expect(plain.token.split(".")).toHaveLength(3);
    // A slot from a page that isn't the web app's: no cookie either.
    const elsewhere = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/login",
      headers: { origin: "https://evil.example", "x-academy-slot": "1" },
      payload: { email, password: PASSWORD },
    });
    expect((elsewhere.json() as AuthResponse).token.split(".")).toHaveLength(3);
    expect(setCookie(elsewhere.headers, 1)).toBeUndefined();
  });

  it("takes a token the web app holds into a cookie once, and clears it at signing out", async () => {
    const { session } = await learner();
    const moved = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/cookie-session",
      headers: { ...bearer(session.token), ...fromWeb(4) },
    });
    expect(moved.statusCode, moved.body).toBe(200);
    expect(moved.json()).toMatchObject({ token: "cs.4", sessionAccount: expect.any(String) });
    const jar = setCookie(moved.headers, 4)!.split(";")[0]!;
    // A handle can't be exchanged, nor can a token outside the web app.
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/auth/cookie-session",
          headers: { ...bearer("cs.4"), cookie: jar, ...fromWeb(5) },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/auth/cookie-session", headers: bearer(session.token) }))
        .statusCode,
    ).toBe(400);

    const out = await ctx.app.inject({
      method: "DELETE",
      url: "/v1/auth/cookie-session/4",
      headers: { ...bearer("cs.4"), cookie: jar, origin: WEB },
    });
    expect(out.statusCode).toBe(200);
    expect(setCookie(out.headers, 4)).toMatch(/Max-Age=0/);
  });

  it("ends the signed-out session on the server too, and only that one", async () => {
    const { email } = await learner();
    const signIn = async () =>
      (
        await ctx.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password: PASSWORD } })
      ).json() as AuthResponse;
    const first = await signIn();
    const second = await signIn();
    const moved = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/cookie-session",
      headers: { ...bearer(first.token), ...fromWeb(2) },
    });
    const jar = setCookie(moved.headers, 2)!.split(";")[0]!;
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/account", headers: bearer(first.token) })).statusCode,
    ).toBe(200);

    const out = await ctx.app.inject({
      method: "DELETE",
      url: "/v1/auth/cookie-session/2",
      headers: { ...bearer("cs.2"), cookie: jar, origin: WEB },
    });
    expect(out.statusCode).toBe(200);
    // A copy of the token taken before signing out, as a bearer and in the cookie: both refused.
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/account", headers: bearer(first.token) })).statusCode,
    ).toBe(401);
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: "/v1/me/account",
          headers: { ...bearer("cs.2"), cookie: jar, origin: WEB },
        })
      ).statusCode,
    ).toBe(401);
    // The person's other session (another device) goes on.
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/account", headers: bearer(second.token) })).statusCode,
    ).toBe(200);
  });

  it("is what an organisation's session becomes too", async () => {
    const owner = await signup(ctx.app);
    const viaCookie = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/cookie-session",
      headers: { ...bearer(owner.token), ...fromWeb(0) },
    });
    const jar = setCookie(viaCookie.headers, 0)!.split(";")[0]!;
    const courses = await ctx.app.inject({
      method: "GET",
      url: "/v1/courses",
      headers: { ...bearer("cs.0"), cookie: jar, origin: WEB },
    });
    expect(courses.statusCode, courses.body).toBe(200);
  });
});

describe("the token behind a handle", () => {
  const allowed = async (o: string | undefined) => o === WEB;
  it("comes from the slot's cookie, from the web app's origin only", async () => {
    const req = { headers: { cookie: `a=1; ${cookieName(7)}=the.jwt.here; b=2`, origin: WEB } };
    expect(cookieOf(req, cookieName(7))).toBe("the.jwt.here");
    expect(await tokenBehind(req, "cs.7", allowed)).toBe("the.jwt.here");
    expect(await tokenBehind(req, "cs.6", allowed)).toBeNull();
    expect(
      await tokenBehind({ headers: { ...req.headers, origin: "https://evil.example" } }, "cs.7", allowed),
    ).toBeNull();
    // Anything that isn't a handle is given back as it is.
    expect(await tokenBehind(req, "a.b.c", allowed)).toBe("a.b.c");
  });
});

describe("making an access token", () => {
  it("needs the password: an open session alone isn't enough", async () => {
    const { session } = await learner();
    const make = (payload: object) =>
      ctx.app.inject({ method: "POST", url: "/v1/me/tokens", headers: bearer(session.token), payload });
    expect((await make({ name: "Agent" })).json().error).toBe("wrong_password");
    expect((await make({ name: "Agent", password: "Not my password 1!" })).json().error).toBe("wrong_password");
    const made = await make({ name: "Agent", password: PASSWORD });
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json().secret).toMatch(/^acad_/);
  });
});
