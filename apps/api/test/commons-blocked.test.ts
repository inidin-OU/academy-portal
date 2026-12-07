import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { blockedBy, getPublic } from "../src/commons/fetch.js";

/**
 * Whether a direct read looks blocked, worth a try through the proxy: by Node's code of the failed
 * connection, not by the words of its message (ADR 0532).
 */
describe("a read the site cut off", () => {
  let server: Server;
  let base: string;
  const limits = { timeoutMs: 2_000, maxBytes: 1024 * 1024, allowPrivate: true };

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/reset") return req.socket.destroy();
      if (req.url === "/silent") return; // never answers: the read's time runs out
      if (req.url === "/forbidden") return res.writeHead(403).end();
      res.writeHead(200, { "content-type": "text/plain" }).end("fine");
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));

  it("takes a dropped connection and a read out of time for a block, by their code", async () => {
    const reset = await getPublic(`${base}/reset`, limits);
    expect(reset).toMatchObject({ error: { reason: "failed", code: "ECONNRESET" } });
    expect(blockedBy(reset)).not.toBeNull();
    const silent = await getPublic(`${base}/silent`, { ...limits, timeoutMs: 300 });
    expect(silent).toMatchObject({ error: { reason: "failed", code: "ETIMEDOUT" } });
    expect(blockedBy(silent)).not.toBeNull();
  });

  it("takes a 403 for one, and neither a page nor a failure without such a code", async () => {
    expect(blockedBy(await getPublic(`${base}/forbidden`, limits))).toBe("403");
    expect(blockedBy(await getPublic(`${base}/fine`, limits))).toBeNull();
    // The words alone count for nothing: they change with Node's releases.
    expect(blockedBy({ error: { ok: false, reason: "failed", detail: "socket hang up" } })).toBeNull();
  });
});
