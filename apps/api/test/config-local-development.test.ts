import { describe, expect, it } from "vitest";
import { loadConfig, localDevelopment } from "../src/config.js";
import { outboundFetch } from "../src/integrations/http.js";

// The development settings (known session key, developer sign-in, private outbound addresses) must not
// open on a server that lacks NODE_ENV.
const server = {
  PUBLIC_WEB_URL: "https://academy.example.org",
  PUBLIC_API_URL: "https://api.academy.example.org",
  DATABASE_URL: "postgres://academy:x@10.20.30.2:5432/academy?sslmode=verify-full",
};

describe("development settings only on one machine", () => {
  it("knows a developer's machine from a server", () => {
    expect(localDevelopment({})).toBe(true);
    expect(
      localDevelopment({
        NODE_ENV: "development",
        DATABASE_URL: "postgres://a:b@127.0.0.1:5432/x",
        PUBLIC_WEB_URL: "http://app.localhost:3000",
      }),
    ).toBe(true);
    expect(
      localDevelopment({ NODE_ENV: "test", ...server, DATABASE_URL: "postgres://a:b@127.0.0.1:55434/x_test" }),
    ).toBe(true);
    expect(localDevelopment(server)).toBe(false);
    expect(localDevelopment({ PUBLIC_WEB_URL: "https://academy.example.org" })).toBe(false);
    expect(localDevelopment({ DATABASE_URL: "postgres://a:b@db.internal:5432/x" })).toBe(false);
    expect(localDevelopment({ REDIS_URL: "redis://10.20.30.2:6379" })).toBe(false);
    expect(localDevelopment({ NODE_ENV: "test", DATABASE_URL: "postgres://a:b@10.20.30.2:5432/x" })).toBe(false);
    // A name that only starts like a loopback address is not one.
    expect(localDevelopment({ PUBLIC_API_URL: "http://127.evil.example:4000" })).toBe(false);
    expect(localDevelopment({ NODE_ENV: "production" })).toBe(false);
  });

  it("takes a database with several hosts as local only when every host is (the failover drill)", () => {
    const drill = "postgres://academy@127.0.0.1:5442,127.0.0.1:5443/academy?target_session_attrs=read-write";
    expect(localDevelopment({ NODE_ENV: "development", DATABASE_URL: drill })).toBe(true);
    expect(
      localDevelopment({ NODE_ENV: "test", DATABASE_URL: "postgres://a:b@localhost:5432,[::1]:5433/x_test" }),
    ).toBe(true);
    expect(
      localDevelopment({
        NODE_ENV: "development",
        DATABASE_URL: "postgres://academy@127.0.0.1:5442,10.20.30.2:5432/academy",
      }),
    ).toBe(false);
    expect(
      localDevelopment({
        NODE_ENV: "development",
        DATABASE_URL: "postgres://academy@db.internal:5432,127.0.0.1:5443/academy",
      }),
    ).toBe(false);
    expect(
      localDevelopment({ NODE_ENV: "development", DATABASE_URL: "postgres://academy@127.0.0.1:5442,/academy" }),
    ).toBe(false);
  });

  it("a server without NODE_ENV=production does not start", () => {
    expect(() => loadConfig(server)).toThrow(/NODE_ENV=\(unset\) is for one machine only/);
    expect(() => loadConfig({ ...server, NODE_ENV: "development" })).toThrow(/a server needs NODE_ENV=production/);
    expect(() => loadConfig({ ...server, NODE_ENV: "production" })).toThrow(/JWT_SECRET must be set/);
    expect(loadConfig({}).authMode).toBe("dev");
  });

  it("the knowledge base's private test switch is refused in production", () => {
    const production = {
      ...server,
      NODE_ENV: "production",
      JWT_SECRET: "s".repeat(40),
      IDENTITY_PEPPER: "p".repeat(32),
      AUTH_MODE: "standard",
      KMS_MASTER_KEY: Buffer.alloc(32, 1).toString("base64"),
      CONSOLE_KMS_KEY: Buffer.alloc(32, 2).toString("base64"),
      SMTP_URL: "smtp://localhost:25",
    };
    expect(loadConfig(production).env).toBe("production");
    // The admin console's own key (ADR 0442): a production API needs it beside the master key.
    const { CONSOLE_KMS_KEY: _, ...withoutConsoleKey } = production;
    expect(() => loadConfig(withoutConsoleKey)).toThrow(/CONSOLE_KMS_KEY must be set in production/);
    expect(() => loadConfig({ ...production, COMMONS_FETCH_ALLOW_PRIVATE: "true" })).toThrow(
      /COMMONS_FETCH_ALLOW_PRIVATE is for tests only/,
    );
  });

  it("outbound calls refuse private addresses unless this is a developer's machine", async () => {
    const before = { NODE_ENV: process.env.NODE_ENV, PUBLIC_WEB_URL: process.env.PUBLIC_WEB_URL };
    try {
      process.env.NODE_ENV = "development";
      process.env.PUBLIC_WEB_URL = "https://academy.example.org";
      await expect(outboundFetch("http://127.0.0.1:9/")).rejects.toThrow(/127\.0\.0\.1 is a private address/);
      delete process.env.NODE_ENV;
      await expect(outboundFetch("http://10.0.0.1:9/")).rejects.toThrow(/private address/);
    } finally {
      for (const [k, v] of Object.entries(before))
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
  });
});
