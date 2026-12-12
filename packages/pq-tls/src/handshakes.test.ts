import type { TLSSocket } from "node:tls";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkGroup,
  flushHandshakesEvery,
  groupName,
  HYBRID_GROUP,
  MAX_HANDSHAKE_KEYS,
  pruneHandshakes,
  recordHandshake,
  storeHandshakes,
  takeHandshakes,
} from "./index.js";

// The handshakes counted for the console's post-quantum overview (ADR 0628).
const socketWith = (name: string | undefined) => ({ getEphemeralKeyInfo: () => (name ? { name } : {}) }) as TLSSocket;

afterEach(() => {
  takeHandshakes();
  vi.useRealTimers();
});

describe("recording handshakes", () => {
  it("counts by host and group, with the first and last sighting", () => {
    const a = new Date("2026-12-11T10:00:00Z");
    const b = new Date("2026-12-11T10:01:00Z");
    recordHandshake("graph.example.test", "P-256", a);
    recordHandshake("graph.example.test", "P-256", b);
    recordHandshake("graph.example.test", HYBRID_GROUP, b);
    expect(takeHandshakes()).toEqual([
      { host: "graph.example.test", group: "P-256", count: 2, firstSeen: a, lastSeen: b },
      { host: "graph.example.test", group: HYBRID_GROUP, count: 1, firstSeen: b, lastSeen: b },
    ]);
    expect(takeHandshakes()).toEqual([]);
  });

  it("keeps at most MAX_HANDSHAKE_KEYS pairs, dropping the one seen longest ago", () => {
    recordHandshake("first.example.test", "X25519");
    for (let i = 0; i < MAX_HANDSHAKE_KEYS - 1; i++) recordHandshake(`h${i}.example.test`, "X25519");
    // Seen again: now the newest, so h0 goes instead.
    recordHandshake("first.example.test", "X25519");
    recordHandshake("last.example.test", "X25519");
    const hosts = takeHandshakes().map((r) => r.host);
    expect(hosts).toHaveLength(MAX_HANDSHAKE_KEYS);
    expect(hosts).toContain("first.example.test");
    expect(hosts).toContain("last.example.test");
    expect(hosts).not.toContain("h0.example.test");
  });

  it("names the NIST curves P-256, P-384 and P-521, as the console does", () => {
    expect(["prime256v1", "secp384r1", "secp521r1", "X25519", HYBRID_GROUP].map(groupName)).toEqual([
      "P-256",
      "P-384",
      "P-521",
      "X25519",
      HYBRID_GROUP,
    ]);
    checkGroup(socketWith("prime256v1"), "graph.example.test");
    expect(takeHandshakes().map((r) => r.group)).toEqual(["P-256"]);
  });

  it("is fed by checkGroup for every handshake, the hybrid too", () => {
    checkGroup(socketWith(HYBRID_GROUP), "own.example.test");
    checkGroup(socketWith("X25519"), "third.example.test");
    checkGroup(socketWith(undefined), "unknown.example.test");
    expect(takeHandshakes().map((r) => `${r.host} ${r.group}`)).toEqual([
      `own.example.test ${HYBRID_GROUP}`,
      "third.example.test X25519",
    ]);
  });
});

describe("writing them out", () => {
  it("passes the component and the records as JSON; nothing for no records", async () => {
    const run = vi.fn(async () => undefined);
    await storeHandshakes(run, "api", []);
    expect(run).not.toHaveBeenCalled();
    const at = new Date("2026-12-11T10:00:00Z");
    await storeHandshakes(run, "relay", [{ host: "h", group: "X25519", count: 3, firstSeen: at, lastSeen: at }]);
    const [text, params] = run.mock.calls[0] as unknown as [string, unknown[]];
    expect(text).toMatch(/^insert into tls_handshakes/);
    expect(params[0]).toBe("relay");
    expect(JSON.parse(params[1] as string)).toEqual([
      { host: "h", group: "X25519", count: 3, firstSeen: at.toISOString(), lastSeen: at.toISOString() },
    ]);
    await pruneHandshakes(run);
    expect((run.mock.calls[1] as unknown as [string])[0]).toMatch(/interval '30 days'/);
  });

  it("flushes on the timer and reports a failing write once until it works again", async () => {
    vi.useFakeTimers();
    const errors: unknown[] = [];
    let fail = true;
    const written: number[] = [];
    const timer = flushHandshakesEvery(
      async (records) => {
        if (fail) throw new Error("database away");
        written.push(records.length);
      },
      (err) => errors.push(err),
      1000,
    );
    recordHandshake("a.example.test", "X25519");
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(errors).toHaveLength(1);
    fail = false;
    recordHandshake("b.example.test", "X25519");
    await vi.advanceTimersByTimeAsync(1000);
    expect(written).toEqual([1]);
    fail = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(errors).toHaveLength(2);
    clearInterval(timer);
  });
});
