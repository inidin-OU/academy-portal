// Checks the database options passed by the real relay startup before it opens a listening socket.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PeerCertificate } from "node:tls";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { nodeKeyPair } from "@academy/relay-protocol";

interface DatabaseOptions {
  ssl?: {
    ca: string;
    rejectUnauthorized: boolean;
    checkServerIdentity(name: string, cert: PeerCertificate): Error | undefined;
  };
}

const fixture = vi.hoisted(() => ({
  connect: vi.fn<(_url: string, _options: DatabaseOptions) => object>(),
  clock: vi.fn<(_sql: object) => Promise<void>>(),
  toCamel: vi.fn(),
  fromCamel: vi.fn(),
  sql: {},
}));

vi.mock("postgres", () => ({
  default: Object.assign(fixture.connect, { toCamel: fixture.toCamel, fromCamel: fixture.fromCamel }),
}));
vi.mock("./zone.js", () => ({ platformTimeZone: "Europe/Paris", checkClock: fixture.clock }));

const dbUrl = "postgres://db.example.test/academy?sslmode=verify-full";
beforeEach(() => {
  vi.resetModules();
  fixture.connect.mockReset().mockReturnValue(fixture.sql);
  // Pause startup at the clock check before heartbeat timers, sockets or process handlers are registered.
  fixture.clock.mockReset().mockReturnValue(new Promise<void>(() => {}));
  vi.stubEnv("RELAY_PUBLIC_URL", "wss://relay.example.test");
  vi.stubEnv("RELAY_NODE_KEY", nodeKeyPair().privateKey);
  vi.stubEnv("RELAY_DATABASE_URL", dbUrl);
  vi.stubEnv("RELAY_DATABASE_SSL_CA_FILE", undefined);
});
afterEach(() => vi.unstubAllEnvs());

it("opens the relay database with the platform zone, both schemas and no explicit TLS override by default", async () => {
  await import("./main.js");
  expect(fixture.connect).toHaveBeenCalledExactlyOnceWith(dbUrl, {
    max: 4,
    idle_timeout: 60,
    connection: { search_path: "public, platform", TimeZone: "Europe/Paris" },
    transform: { column: { from: fixture.toCamel, to: fixture.fromCamel } },
  });
  expect(fixture.clock).toHaveBeenCalledExactlyOnceWith(fixture.sql);
});

it("passes the configured CA to this connection and checks certificates against the hostname from the database URL", async () => {
  const dir = mkdtempSync(join(tmpdir(), "relay-ca-"));
  try {
    const path = join(dir, "ca.pem");
    writeFileSync(path, "example CA fixture");
    vi.stubEnv("RELAY_DATABASE_SSL_CA_FILE", path);
    await import("./main.js");
    expect(fixture.clock).toHaveBeenCalledExactlyOnceWith(fixture.sql);
    const ssl = fixture.connect.mock.calls[0]![1].ssl!;
    expect(ssl).toMatchObject({ ca: "example CA fixture", rejectUnauthorized: true });
    const cert = { subjectaltname: "DNS:db.example.test" } as PeerCertificate;
    expect(ssl.checkServerIdentity("unused.example.test", cert)).toBeUndefined();
    const other = { subjectaltname: "DNS:other.example.test" } as PeerCertificate;
    expect(ssl.checkServerIdentity("unused.example.test", other)).toBeInstanceOf(Error);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("refuses a database past this machine without sslmode=verify-full, before it opens anything (ADR 0615)", async () => {
  vi.stubEnv("RELAY_DATABASE_URL", "postgres://db.example.test/academy?sslmode=require");
  // The first exit stops main() there (as the real one would); the catch's second only counts.
  const codes: (number | undefined)[] = [];
  const exit = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    codes.push(code);
    if (codes.length === 1) throw new Error("stopped");
  }) as typeof process.exit);
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await import("./main.js");
    await vi.waitFor(() => expect(codes).toContain(1));
    expect(codes[0]).toBe(1);
    expect(error.mock.calls[0]?.[0]).toMatch(/^RELAY_DATABASE_URL: .*needs \?sslmode=verify-full/);
    expect(fixture.connect).not.toHaveBeenCalled();
  } finally {
    exit.mockRestore();
    error.mockRestore();
  }
});

it("lets a database on this machine go without TLS", async () => {
  vi.stubEnv("RELAY_DATABASE_URL", "postgres://academy_relay:pw@127.0.0.1:5432/academy");
  await import("./main.js");
  expect(fixture.connect).toHaveBeenCalledOnce();
});
