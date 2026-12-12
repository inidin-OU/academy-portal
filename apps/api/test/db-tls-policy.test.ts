// Guard (ADR 0615): a database or Redis past this machine is reached only with a checked certificate.
import { describe, expect, it } from "vitest";
import { fixConnectionTls, withVerifyFull } from "../src/db/connection-tls-cli.js";
import { checkConnectionTls, databaseTlsProblem, redisTlsProblem } from "../src/db/tls-policy.js";

const db = (url: string) => databaseTlsProblem("DATABASE_URL", url);
const redis = (url: string) => redisTlsProblem("REDIS_URL", url);

describe("database TLS policy", () => {
  it("lets a database on this machine go without TLS", () => {
    for (const url of [
      "postgres://a:b@localhost:5432/x",
      "postgres://a:b@127.0.0.1:5432/x?sslmode=disable",
      "postgresql://a:b@[::1]:5432/x",
      "postgres://a@/academy?host=/run/postgresql",
      "postgres://a@127.0.0.1:5442,127.0.0.1:5443/academy",
      "postgres://academy_portal:pw@postgres:5432/academy",
    ])
      expect(db(url), url).toBeUndefined();
  });

  it("asks verify-full of any other host: sslmode can't be weaker than verify-full", () => {
    for (const mode of [
      "",
      "?sslmode=disable",
      "?sslmode=allow",
      "?sslmode=prefer",
      "?sslmode=require",
      "?sslmode=verify-ca",
    ])
      expect(db(`postgres://a:b@10.20.30.20:5432/academy${mode}`), mode).toMatch(/needs \?sslmode=verify-full/);
    expect(db("postgres://a:b@10.20.30.20:5432/academy?sslmode=verify-full")).toBeUndefined();
    expect(db("postgres://a:b@db.example.org/academy?sslmode=verify-full&application_name=x")).toBeUndefined();
  });

  it("reads the last sslmode, as libpq does, and checks every host of a multi-host URL", () => {
    expect(db("postgres://a@10.0.0.2/x?sslmode=verify-full&sslmode=require")).toMatch(/sslmode=require/);
    expect(db("postgres://a@127.0.0.1:5442,10.20.30.2:5432/academy")).toMatch(/verify-full/);
    expect(db("postgres://a@127.0.0.1:5442,10.20.30.2:5432/academy?sslmode=verify-full")).toBeUndefined();
  });

  it("doesn't take a name that only starts like the loopback for it", () => {
    expect(db("postgres://a@127.db.example/x")).toMatch(/verify-full/);
    expect(db("postgres://a@db.localhost/x")).toMatch(/verify-full/);
  });

  it("refuses what is no postgres URL", () => {
    expect(db("mysql://a@localhost/x")).toMatch(/no postgres/);
  });
});

describe("Redis TLS policy", () => {
  it("asks rediss:// of a Redis on another machine", () => {
    expect(redis("redis://localhost:6379")).toBeUndefined();
    expect(redis("redis://redis:6379")).toBeUndefined();
    expect(redis("redis://:pw@10.20.30.20:6380")).toMatch(/needs rediss:\/\//);
    expect(redis("rediss://:pw@10.20.30.20:6380")).toBeUndefined();
  });

  it("stops the start on the first wrong setting", () => {
    const ok = { DATABASE_URL: "postgres://a@localhost/x", REDIS_URL: "redis://localhost:6379" };
    expect(() => checkConnectionTls(ok)).not.toThrow();
    expect(() =>
      checkConnectionTls({ ...ok, CONTROL_DATABASE_URL: "postgres://a@10.0.0.9/c?sslmode=require" }),
    ).toThrow(/^CONTROL_DATABASE_URL:/);
    expect(() => checkConnectionTls({ ...ok, REDIS_URL: "redis://10.0.0.9:6379" })).toThrow(/^REDIS_URL:/);
  });
});

describe("the update's settings fix (connection-tls-cli)", () => {
  const remote = "postgres://academy_portal:Pw0rd$1@10.20.30.20:5432/academy";
  const ca = "DATABASE_SSL_CA_FILE=/etc/academy/db-ca.crt\n";
  const there = () => true;

  it("sets sslmode=verify-full where the server's CA is set, and changes nothing else", () => {
    const text = `A=1\nDATABASE_URL=${remote}?sslmode=require\n${ca}REDIS_URL=rediss://:pw@10.20.30.20:6380\nZ=2\n`;
    const r = fixConnectionTls(text, there);
    expect(r.problem).toBeUndefined();
    expect(r.text).toBe(text.replace("sslmode=require", "sslmode=verify-full"));
    expect(r.changed).toEqual([expect.stringMatching(/^DATABASE_URL: sslmode=verify-full now/)]);
  });

  it("adds sslmode where the URL had none, and leaves a verify-full or local URL alone", () => {
    expect(withVerifyFull(`${remote}?application_name=x`)).toBe(`${remote}?application_name=x&sslmode=verify-full`);
    const fine = `DATABASE_URL=${remote}?sslmode=verify-full\nREDIS_URL=redis://127.0.0.1:6379\n`;
    expect(fixConnectionTls(fine, there)).toEqual({ text: fine, changed: [] });
  });

  it("names what it can't fix: no CA of the server's own, or Redis without TLS", () => {
    expect(fixConnectionTls(`DATABASE_URL=${remote}?sslmode=require\n`, there).problem).toMatch(/verify-full/);
    expect(fixConnectionTls(`DATABASE_URL=${remote}\n${ca}`, () => false).problem).toMatch(/verify-full/);
    const redis = `DATABASE_URL=${remote}?sslmode=verify-full\nREDIS_URL=redis://:pw@10.20.30.20:6379\n`;
    expect(fixConnectionTls(redis, there).problem).toMatch(/^REDIS_URL: .*rediss:\/\//);
  });
  it("fixes the relay's settings with the relay's CA, and names a relay URL it can't fix", () => {
    const relay = `RELAY_NODE_NAME=main\nRELAY_DATABASE_URL=${remote}?sslmode=require\nRELAY_DATABASE_SSL_CA_FILE=/etc/academy/db-ca.crt\n`;
    const r = fixConnectionTls(relay, there);
    expect(r.problem).toBeUndefined();
    expect(r.text).toBe(relay.replace("sslmode=require", "sslmode=verify-full"));
    expect(r.changed).toEqual([expect.stringMatching(/^RELAY_DATABASE_URL: sslmode=verify-full now/)]);
    // The API's CA setting doesn't count for the relay's URL.
    expect(fixConnectionTls(`RELAY_DATABASE_URL=${remote}\n${ca}`, there).problem).toMatch(
      /^RELAY_DATABASE_URL: .*verify-full/,
    );
  });
});
