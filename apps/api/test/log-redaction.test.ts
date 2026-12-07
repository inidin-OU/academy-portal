import Fastify from "fastify";
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { errorForLog, loggerOptions, maskedPath, quietNotFound } from "../src/http/log-redaction.js";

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
});
