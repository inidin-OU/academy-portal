import Fastify, { LogController } from "fastify";
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import {
  errorForLog,
  eventOf,
  frameOf,
  genReqId,
  loggerOptions,
  maskedPath,
  quietNotFound,
  redactText,
  type OpsEvent,
} from "../src/http/log-redaction.js";
import { installRequestContext, logContext, withLogContext } from "../src/logging/context.js";

/** No tokens and no row values in the API's log. */
describe("the API's log", () => {
  it("names a request by its route, never by its address", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const app = Fastify({ logger: { ...loggerOptions("info"), stream } });
    quietNotFound(app);
    app.get("/v1/calendar/feed/:tenant/:token", async () => "ok");
    await app.ready();
    await app.inject({ method: "GET", url: "/v1/calendar/feed/t1/s3cr3t-feed-token-abcdefghijkl.ics?x=1" });
    await app.inject({ method: "GET", url: "/v1/auth/invite?token=invite-secret-0123456789" });
    await app.inject({
      method: "GET",
      url: "/scorm/abcdefabcdefabcdefabcdef0123/index.html",
      headers: { authorization: "Bearer top-secret", cookie: "cs.0=handle" },
    });
    await app.close();
    const log = lines.join("");
    expect(log).toContain("/v1/calendar/feed/:tenant/:token");
    for (const secret of [
      "s3cr3t-feed-token",
      "invite-secret",
      "abcdefabcdefabcdefabcdef0123",
      "top-secret",
      "cs.0=handle",
    ])
      expect(log).not.toContain(secret);
  }, 60_000);

  it("keeps an error's kind and message, not the row's values", () => {
    const err = Object.assign(new Error('duplicate key value violates unique constraint "users_email_key"'), {
      code: "23505",
      detail: "Key (email)=(ada@example.test) already exists.",
      parameters: ["ada@example.test"],
      query: "insert into users …",
    });
    const out = JSON.stringify(errorForLog(err));
    expect(out).toContain("23505");
    expect(out).toContain("users_email_key");
    expect(out).not.toContain("ada@example.test");
    expect(out).not.toContain("insert into users");
  });

  it("masks what may be a secret in an address no route matched", () => {
    expect(maskedPath("/v1/media/eyJhbGciOiJIUzI1NiJ9.payload.sig/video.mp4?t=1")).toBe("/v1/media/:masked/video.mp4");
    expect(maskedPath("/v1/courses")).toBe("/v1/courses");
  });

  it("redacts secrets, query strings, email addresses and long tokens in a text", () => {
    const text = redactText(
      "mail ada@example.test failed at https://x.test/cb?code=abc&state=def with Bearer abcdefghijk " +
        "password=hunter2 key 0123456789abcdef0123456789abcdef0123456789 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig",
    );
    for (const secret of ["ada@example.test", "code=abc", "abcdefghijk", "hunter2", "0123456789abcdef0123", "eyJhbGci"])
      expect(text).not.toContain(secret);
    expect(text).toContain("https://x.test/cb?[query]");
    expect(redactText("Why? It failed.")).toBe("Why? It failed.");
    expect(redactText("a few words ".repeat(10), 10)).toHaveLength(10);
  });
});

/** One format for every line, a request's id from nginx to the answer, and errors as events (ADR 0667). */
describe("the common log format", () => {
  function app(events: OpsEvent[]) {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const format = { component: "portal-api", context: logContext, onEvent: (e: OpsEvent) => events.push(e) };
    const server = Fastify({
      logger: { ...loggerOptions("info", format), stream },
      genReqId,
      logController: new LogController({ requestIdLogLabel: "requestId" }),
    });
    installRequestContext(server);
    return { server, lines };
  }

  it("takes a well-formed X-Request-Id, makes one for a missing or broken one, and answers with it", async () => {
    const { server } = app([]);
    server.get("/ok", async () => "ok");
    await server.ready();
    const given = "0123456789abcdef0123456789abcdef";
    expect((await server.inject({ url: "/ok", headers: { "x-request-id": given } })).headers["x-request-id"]).toBe(
      given,
    );
    const made = (await server.inject({ url: "/ok", headers: { "x-request-id": "bad id" } })).headers["x-request-id"];
    expect(made).toMatch(/^[0-9a-f]{32}$/);
    expect((await server.inject({ url: "/ok" })).headers["x-request-id"]).toMatch(/^[0-9a-f]{32}$/);
    await server.close();
  });

  it("writes every line with its time, level, component, host and request, and an error as an event", async () => {
    const events: OpsEvent[] = [];
    const { server, lines } = app(events);
    const tenant = "0b5f1f9e-1d3a-4c55-9a43-6d2f3e5d7a10";
    server.get("/fails", async () => {
      // A service's own logger (app.log) inside the request: the context names the request.
      server.log.error(
        { err: Object.assign(new Error("no row for ada@example.test"), { code: "P0002" }), tenantId: tenant },
        "lookup failed",
      );
      return "ok";
    });
    await server.ready();
    await server.inject({ url: "/fails", headers: { "x-request-id": "req-0123456789" } });
    await server.close();
    const line = lines.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l.msg === "lookup failed");
    expect(line).toMatchObject({ level: "error", component: "portal-api", requestId: "req-0123456789", code: "P0002" });
    expect(typeof line?.host).toBe("string");
    expect(String(line?.time)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(String(line?.stack)).toContain("at ");
    expect(JSON.stringify(line)).not.toContain("ada@example.test");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      component: "portal-api",
      level: "error",
      code: "P0002",
      tenant,
      requestId: "req-0123456789",
    });
    expect(events[0]?.msg).toBe("lookup failed");
    expect(events[0]?.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it("names a job's kind and id on the lines written inside it", () => {
    const events: OpsEvent[] = [];
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const server = Fastify({
      logger: {
        ...loggerOptions("info", { component: "portal-worker", context: logContext, onEvent: (e) => events.push(e) }),
        stream,
      },
    });
    const job = { kind: "factory.order", id: "8d2b6c1e-0f4a-4b7e-9d65-1c2b3a4d5e6f" };
    withLogContext({ job, requestId: "req-0123456789" }, () =>
      server.log.child({ component: "portal-factory" }).error("stage failed"),
    );
    const line = JSON.parse(lines.at(-1) ?? "{}") as Record<string, unknown>;
    expect(line).toMatchObject({ component: "portal-factory", job, requestId: "req-0123456789" });
    // The component once, the child's.
    expect((lines.at(-1)?.match(/"component"/g) ?? []).length).toBe(1);
    expect(events[0]).toMatchObject({ component: "portal-factory", job, requestId: "req-0123456789" });
  });

  it("groups the same error by its fingerprint, wherever its line moved", () => {
    const at = (line: number) =>
      `Error: no credit\n    at sweep (/opt/academy/apps/api/dist/kits/factory/worker.js:${line}:7)\n    at process (node:internal/x:1:1)`;
    const a = eventOf({ component: "portal-factory", level: "error", msg: "job 41 failed", stack: at(120) });
    const b = eventOf({ component: "portal-factory", level: "error", msg: "job 7 failed", stack: at(133) });
    const c = eventOf({ component: "portal-api", level: "error", msg: "job 7 failed", stack: at(133) });
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(c.fingerprint).not.toBe(a.fingerprint);
    expect(frameOf(at(120))).toBe("sweep (dist/kits/factory/worker.js)");
  });
});
