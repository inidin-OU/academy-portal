import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { providerCall } from "../src/integrations/http.js";
import { Docling } from "../src/knowledge/docling.js";

// On the new servers docling-serve runs on 127.0.0.1 next to the API (DOCLING_URL). The guard for
// addresses an organisation chose (outboundFetch) refused it in production, so every file upload
// stayed at reader_unavailable.

let server: Server;
let base = "";
beforeAll(async () => {
  server = createServer((req, res) => {
    const json = (body: unknown) =>
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url === "/v1/convert/file/async")
      return req.resume().on("end", () => json({ task_id: "t1", task_status: "pending" }));
    if (req.url === "/v1/status/poll/t1") return json({ task_id: "t1", task_status: "success" });
    if (req.url === "/v1/result/t1") return json({ status: "success", document: { md_content: "# Read" } });
    if (req.url === "/inward") return res.writeHead(302, { location: "http://127.0.0.1:1/secret" }).end();
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubEnv("NODE_ENV", "production");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise((r) => server.close(r));
});

describe("Docling on a private address in production", () => {
  it("reads a file through the operator's Docling on 127.0.0.1", async () => {
    const docling = new Docling({ url: base, apiKey: "k", pollMs: 1 });
    expect(await docling.toMarkdown(Buffer.from("a,b\n1,2\n"), "table.csv")).toBe("# Read");
  });

  it("keeps the guard for every other provider call", async () => {
    await expect(providerCall("org-server", `${base}/v1/status/poll/t1`, {})).rejects.toThrow(/private address/);
  });

  it("follows no redirect away from Docling", async () => {
    await expect(
      providerCall("docling", `${base}/inward`, {}, { allowPrivate: true, redirect: "error" }),
    ).rejects.toThrow(/redirected/);
  });
});
