import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pruneHandshakes } from "@academy/pq-tls";
import { bearer, createTestApp, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { registerNode, setNodeStatus } from "../src/labs/nodes.js";
import { addHandshakes } from "../src/ops/tls-handshakes.js";

/**
 * The key exchange of every outgoing handshake (ADR 0628): counts add up per component, host and group, old rows go,
 * and the connector host and the lab nodes report theirs to the API, which checks what they send.
 */
const HOST_SECRET = "connector-host-secret-for-tls-tests";
let ctx: TestContext;
const sql = () => ctx.services.sql;
// Hosts of this run only: the test database is shared by the test files.
const run = randomBytes(4).toString("hex");
const host = (name: string) => `${name}-${run}.example.test`;

beforeAll(async () => {
  const base = loadConfig();
  ctx = await createTestApp({ knowledge: { ...base.knowledge, hostSecret: HOST_SECRET } }, { nodes: true });
}, 60_000);
afterAll(async () => {
  await sql()`delete from tls_handshakes where host like ${`%-${run}.example.test`}`;
  await ctx.close();
});

const rowsFor = (h: string) =>
  sql()<{ component: string; tlsGroup: string; handshakes: string; firstSeen: Date; lastSeen: Date }[]>`
    select component, tls_group, handshakes::text, first_seen, last_seen from ops_tls_handshakes
    where host = ${h} order by component, tls_group`;

const record = (h: string, group: string, count: number, first: string, last: string) => ({
  host: h,
  group,
  count,
  firstSeen: first,
  lastSeen: last,
});

describe("tls_handshakes", () => {
  it("adds counts and widens the first and last sighting; a pair named twice in a batch counts once", async () => {
    const h = host("graph");
    await addHandshakes(sql(), "api", [record(h, "P-256", 2, "2026-12-10T10:00:00Z", "2026-12-10T11:00:00Z")]);
    await addHandshakes(sql(), "api", [
      record(h, "P-256", 3, "2026-12-10T09:00:00Z", "2026-12-10T10:30:00Z"),
      record(h, "P-256", 1, "2026-12-10T12:00:00Z", "2026-12-10T12:00:00Z"),
      record(h, "X25519MLKEM768", 1, "2026-12-10T12:00:00Z", "2026-12-10T12:00:00Z"),
    ]);
    await addHandshakes(sql(), "relay", [record(h, "P-256", 1, "2026-12-10T12:00:00Z", "2026-12-10T12:00:00Z")]);
    const rows = await rowsFor(h);
    expect(rows.map((r) => [r.component, r.tlsGroup, r.handshakes])).toEqual([
      ["api", "P-256", "6"],
      ["api", "X25519MLKEM768", "1"],
      ["relay", "P-256", "1"],
    ]);
    expect(rows[0]!.firstSeen.toISOString()).toBe("2026-12-10T09:00:00.000Z");
    expect(rows[0]!.lastSeen.toISOString()).toBe("2026-12-10T12:00:00.000Z");
  });

  it("deletes the rows unseen for 30 days", async () => {
    const old = host("old");
    const recent = host("recent");
    const now = new Date().toISOString();
    await addHandshakes(sql(), "api", [
      record(old, "X25519", 1, "2026-01-01T00:00:00Z", new Date(Date.now() - 31 * 86_400_000).toISOString()),
      record(recent, "X25519", 1, now, now),
    ]);
    await pruneHandshakes((text, params) => sql().unsafe(text, params as never[]));
    expect(await rowsFor(old)).toEqual([]);
    expect(await rowsFor(recent)).toHaveLength(1);
  });
});

describe("the connector host's report", () => {
  it("takes only the host's secret and checked records", async () => {
    const h = host("sharepoint");
    const payload = [record(h, "P-384", 4, "2026-12-11T08:00:00Z", "2026-12-11T09:00:00Z")];
    const post = (headers: Record<string, string>, body: unknown) =>
      ctx.app.inject({ method: "POST", url: "/v1/connector/tls-handshakes", headers, payload: body as object });
    expect((await post({}, payload)).statusCode).toBe(401);
    expect((await post(bearer("not-the-secret"), payload)).statusCode).toBe(401);
    expect((await post(bearer(HOST_SECRET), [{ ...payload[0], group: "P 256; drop" }])).statusCode).toBe(400);
    expect((await post(bearer(HOST_SECRET), payload)).statusCode).toBe(204);
    expect((await rowsFor(h)).map((r) => [r.component, r.tlsGroup, r.handshakes])).toEqual([
      ["connector-host", "P-384", "4"],
    ]);
  });
});

describe("a lab node's heartbeat", () => {
  const beat = {
    version: "x",
    languages: ["python"],
    capacity: { cpus: 1, memTotalMb: 1, memFreeMb: 1, load1: 0, running: 0, slots: 1 },
  };

  it("stores its handshakes under lab-node:<id>, and refuses or leaves out what doesn't fit", async () => {
    const name = `tls-${run}`;
    const { node, token } = await registerNode(sql(), { name });
    const h = host("ollama");
    const send = (tls: unknown) =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/lab-nodes/heartbeat",
        headers: bearer(token),
        payload: { ...beat, tls },
      });
    const ok = await send([record(h, "X25519", 2, "2026-12-11T08:00:00Z", "2026-12-11T08:05:00Z")]);
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await rowsFor(h)).map((r) => [r.component, r.tlsGroup, r.handshakes])).toEqual([
      [`lab-node:${node.id}`, "X25519", "2"],
    ]);
    // Without the field, as older agents send it.
    expect((await send(undefined)).statusCode).toBe(200);
    const one = record(h, "X25519", 1, "2026-12-11T08:00:00Z", "2026-12-11T08:05:00Z");
    expect((await send(Array.from({ length: 101 }, () => one))).statusCode).toBe(400);
    expect((await send([{ ...one, host: "h".repeat(256) }])).statusCode).toBe(400);
    expect((await send([{ ...one, group: "x".repeat(41) }])).statusCode).toBe(400);
    expect((await send([{ ...one, lastSeen: "yesterday" }])).statusCode).toBe(400);
    // A group of other characters passes the shared schema but is left out.
    const odd = host("odd");
    expect((await send([{ ...one, host: odd, group: "P 256; drop" }])).statusCode).toBe(200);
    expect(await rowsFor(odd)).toEqual([]);
    await setNodeStatus(sql(), name, "removed");
  });
});
