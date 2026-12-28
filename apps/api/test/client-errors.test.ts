import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OpsEvent } from "../src/http/log-redaction.js";
import { appEvent, dartFrames, webEvent } from "../src/logging/client-errors.js";
import { scopeOfRequest } from "../src/modules/mcp/scopes.js";
import {
  authHeaders,
  bearer,
  createTestApp,
  pairLearningApp,
  platformAccountSession,
  signup,
  type TestContext,
} from "./helpers.js";

/**
 * The errors of the portal's pages and of the learning app as events (central logging, ADR 0669): open to a
 * browser signed in or not, the app's only with its own token, redacted again, the organisation kept and never the
 * person, and limited per address.
 */
let ctx: TestContext;
const seen: { event: OpsEvent; count: number }[] = [];
beforeAll(async () => {
  ctx = await createTestApp({}, { onClientEvent: (event, count) => seen.push({ event, count }) });
}, 60_000);
afterAll(() => ctx.close());

let address = 0;
/** Each test from an address of its own, so the per-address limit of one doesn't touch another. */
const nextAddress = () => `10.77.${Math.floor(++address / 250)}.${(address % 250) + 1}`;
const report = { message: "TypeError: x is undefined", page: "/courses/[courseId]", agent: "Firefox 133 (Windows)" };

describe("the browsers' error reports", () => {
  it("takes one without a session, as an event of portal-web without an organisation", async () => {
    seen.length = 0;
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/client-errors",
      remoteAddress: nextAddress(),
      payload: {
        ...report,
        message: "failed for anna@example.com",
        stack: "Error\n    at f (https://p/_next/x.js:1:2)",
      },
    });
    expect(res.statusCode).toBe(204);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.event).toMatchObject({ component: "portal-web", level: "error", tenant: null });
    expect(seen[0]?.event.msg).toBe("/courses/[courseId]: failed for [email]");
    expect(seen[0]?.event.stack?.split("\n")[0]).toBe("browser: Firefox 133 (Windows)");
  });

  it("keeps the organisation of a signed-in session, never the person", async () => {
    seen.length = 0;
    const owner = await signup(ctx.app);
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/client-errors",
      remoteAddress: nextAddress(),
      headers: bearer(owner.token),
      payload: report,
    });
    expect(res.statusCode).toBe(204);
    expect(seen[0]?.event.tenant).toBe(owner.user.tenantId);
    expect(JSON.stringify(seen[0]?.event)).not.toContain(owner.user.id);
  });

  it("refuses a page with an address's query or a malformed body", async () => {
    for (const payload of [{ ...report, page: "/courses?id=1" }, { page: "/x" }, { ...report, agent: "<script>" }]) {
      const res = await ctx.app.inject({
        method: "POST",
        url: "/v1/client-errors",
        remoteAddress: nextAddress(),
        payload,
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it("limits one address to 20 a minute", async () => {
    const remoteAddress = nextAddress();
    const codes: number[] = [];
    for (let i = 0; i < 21; i++)
      codes.push(
        (await ctx.app.inject({ method: "POST", url: "/v1/client-errors", remoteAddress, payload: report })).statusCode,
      );
    expect(codes.slice(0, 20).every((c) => c === 204)).toBe(true);
    expect(codes[20]).toBe(429);
  });
});

describe("the learning app's error reports", () => {
  const body = {
    app: { version: "0.1.12", platform: "android" },
    reports: [
      {
        type: "StateError",
        message: "Bad state: No element",
        stack:
          "#0      List.first (dart:core-patch/growable_array.dart:343:5)\n#1      main (package:app/main.dart:10:5)",
        fatal: true,
        count: 3,
      },
    ],
  };

  it("takes them with the paired app's token, counted, as fatal events of companion", async () => {
    seen.length = 0;
    const person = await platformAccountSession(ctx);
    const device = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, person);
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/app/errors",
      remoteAddress: nextAddress(),
      headers: await authHeaders(device.access_token, "POST", "/v1/app/errors"),
      payload: body,
    });
    expect(res.statusCode).toBe(204);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ count: 3, event: { component: "companion", level: "fatal", code: "StateError" } });
    expect(seen[0]?.event.stack?.split("\n")[0]).toBe("app: 0.1.12 (android)");
    expect(seen[0]?.event.frame).toBe("List.first (dart:core-patch/growable_array.dart)");
  });

  it("refuses a browser's session and anyone without a token", async () => {
    const owner = await signup(ctx.app);
    const signedIn = await ctx.app.inject({
      method: "POST",
      url: "/v1/app/errors",
      remoteAddress: nextAddress(),
      headers: bearer(owner.token),
      payload: body,
    });
    expect(signedIn.statusCode).toBe(403);
    const anonymous = await ctx.app.inject({
      method: "POST",
      url: "/v1/app/errors",
      remoteAddress: nextAddress(),
      payload: body,
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it("needs only the scope every app connection has", () => {
    expect(scopeOfRequest("POST", "/v1/app/errors", "app")).toBe("learn:read");
  });
});

describe("the events", () => {
  it("turn Dart frames into frames the fingerprint takes", () => {
    expect(dartFrames("#0      main (package:app/main.dart:10:5)")).toBe("    at main (package:app/main.dart:10:5)");
  });

  it("group one kind across pages' numbers and devices' versions", () => {
    const a = webEvent({ message: "TypeError: no 12", page: "/a/[id]" }, null);
    const b = webEvent({ message: "TypeError: no 13", page: "/a/[id]", agent: "Chrome 131 (Android)" }, null);
    expect(a.fingerprint).toBe(b.fingerprint);
    const r = { type: "List<int>", message: "Bad state" };
    const one = appEvent({ version: "0.1.1", platform: "linux" }, r, null);
    const two = appEvent({ version: "0.1.2", platform: "android" }, r, null);
    expect(one.fingerprint).toBe(two.fingerprint);
    expect(one.code).toBe("List_int_");
  });
});
