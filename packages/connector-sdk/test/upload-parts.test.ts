import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PortalClient } from "../src/portal";

/** A large file in parts (portal ADR 0475): each part again after a failure, from where the portal stands. */

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "sdk-parts-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("sending a large file", () => {
  it("announces it, sends its parts, and goes on after a failed part from where the portal stands", async () => {
    const size = 40 * 1024 * 1024;
    const path = join(dir, "big.csv");
    await writeFile(path, Buffer.alloc(size, "x"));
    const partBytes = 16 * 1024 * 1024;
    let received = 0;
    let failOnce = true;
    const seen: string[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const u = new URL(url);
      seen.push(`${init.method} ${u.search}`);
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
      if (init.method === "POST") return json(201, { parts: { size, received, partBytes } });
      if (init.method === "GET") return json(200, { parts: { size, received, partBytes } });
      const offset = Number(u.searchParams.get("offset"));
      const body = Buffer.from(await new Response(init.body).arrayBuffer());
      if (offset === partBytes && failOnce) {
        failOnce = false;
        return json(503, { error: "unavailable", message: "try again" });
      }
      received = offset + body.length;
      return json(200, { parts: { size, received, partBytes, done: received === size }, result: "reading" });
    }) as unknown as typeof fetch;
    const portal = new PortalClient("http://portal.test", { token: "t" }, fetchImpl);
    const out = await portal.uploadFile<{ result: string }>(
      "/content",
      "/content/parts",
      { path, size, sha256: "a".repeat(64) },
      "text/csv",
    );
    expect(out.result).toBe("reading");
    expect(received).toBe(size);
    expect(seen).toEqual([
      "POST ",
      "PUT ?offset=0",
      `PUT ?offset=${partBytes}`,
      "GET ",
      `PUT ?offset=${partBytes}`,
      `PUT ?offset=${2 * partBytes}`,
    ]);
  }, 60_000);
});
