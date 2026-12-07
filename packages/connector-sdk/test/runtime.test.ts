import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import type { ConnectorConfig, ConnectorSource } from "@academy/connector-protocol";
import { ConnectorRuntime, defineConnector, type Change } from "../src/index";

const quiet = { info() {}, warn() {}, error() {} };

const manifest = {
  id: "test.memory",
  name: { en: "Memory" },
  version: "1.2.3",
  protocol: 1,
  publisher: "tests",
  contentTypes: ["document"],
  capabilities: { sync: true, browse: true, fetch: true },
  settings: [{ key: "secret", type: "secret", label: { en: "Secret" }, required: true, scope: "local" }],
  sourceSettings: [{ key: "folder", type: "path", label: { en: "Folder" }, browse: true }],
};

/** What the source holds: name → content. */
let files: Record<string, string> = {};

const memory = defineConnector({
  manifest,
  async test(settings) {
    return { account: `memory with ${String(settings.secret).length} characters` };
  },
  async browse(_settings, _source, _field, path) {
    return { path, entries: [{ name: "a", path: "a", kind: "folder", hasChildren: false }] };
  },
  async *changes(): AsyncGenerator<Change, string | null, void> {
    for (const [name, text] of Object.entries(files))
      yield { type: "upsert", item: { externalId: name, path: `/${name}`, title: name, etag: String(text.length) } };
    return null;
  },
  async read(_ctx, externalId) {
    return {
      stream: Readable.from([Buffer.from(files[externalId] ?? "")]),
      name: externalId,
      mime: externalId.endsWith(".pdf") ? "application/pdf" : "text/markdown",
    };
  },
});

interface Seen {
  method: string;
  url: string;
  type: string | undefined;
  body: Buffer;
}

/** A portal stand-in: config, data API and channel, recording what arrives. */
async function fakePortal(opts: {
  sources: ConnectorSource[];
  known?: { externalId: string; etag: string }[];
  fileTypes?: string[];
}) {
  const seen: Seen[] = [];
  const sockets: WebSocket[] = [];
  const messages: Record<string, unknown>[] = [];
  const config: ConnectorConfig = {
    protocol: 1,
    connector: { id: "c1", name: "Memory", mode: "customer", type: "test.memory" },
    settings: {},
    sources: opts.sources,
    limits: {
      maxFileBytes: 1024 * 1024,
      maxMarkdownBytes: 1024 * 1024,
      batchSize: 2,
      fileTypes: opts.fileTypes ?? ["pdf", "md", "txt"],
    },
  };
  const read = (req: IncomingMessage) =>
    new Promise<Buffer>((resolve) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c)).on("end", () => resolve(Buffer.concat(chunks)));
    });
  const server: Server = createServer(async (req, res) => {
    const body = await read(req);
    seen.push({ method: req.method!, url: req.url!, type: req.headers["content-type"], body });
    const json = (v: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (req.headers.authorization !== "Bearer ck_test")
      return res.writeHead(401).end(JSON.stringify({ error: "unauthorized" }));
    const url = req.url!;
    if (url === "/v1/connector/config") return json(config);
    if (url.endsWith("/state")) return json(req.method === "GET" ? { cursor: null } : { ok: true });
    if (url.includes("/documents?after=")) return json({ documents: opts.known ?? [], next: null });
    if (url.endsWith("/documents") && req.method === "POST") {
      const docs = (JSON.parse(body.toString()) as { documents: { externalId: string }[] }).documents;
      return json({ needContent: docs.map((d) => d.externalId), skipped: [] });
    }
    if (url.endsWith("/documents/delete"))
      return json({ deleted: (JSON.parse(body.toString()) as { externalIds: string[] }).externalIds.length });
    return json({ ok: true });
  });
  const wss = new WebSocketServer({ server });
  wss.on("connection", (ws, req) => {
    if (req.headers.authorization !== "Bearer ck_test") return ws.close(4401, "revoked");
    sockets.push(ws);
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      messages.push(msg);
      if (msg.op === "hello") ws.send(JSON.stringify({ op: "welcome", connectorId: "c1", protocol: 1 }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    seen,
    messages,
    sockets,
    config,
    close: () => {
      for (const s of sockets) s.terminate();
      wss.close();
      server.close();
    },
  };
}

const source = (id: string, contentPolicy: "markdown_only" | "files_allowed" = "files_allowed"): ConnectorSource => ({
  id,
  name: id,
  settings: { folder: "/" },
  contentPolicy,
  syncEvery: 3600,
  paused: false,
  syncRequested: false,
  lastSyncAt: new Date().toISOString(),
});

const until = async (pred: () => boolean, timeout = 3000) => {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > timeout) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
};

let cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanup.reverse()) await c();
  cleanup = [];
});

async function setup(
  sources: ConnectorSource[],
  extra: { known?: { externalId: string; etag: string }[]; token?: string } = {},
) {
  const portal = await fakePortal({ sources, known: extra.known });
  const runtime = new ConnectorRuntime(memory, {
    portalUrl: portal.url,
    auth: { token: extra.token ?? "ck_test" },
    local: { secret: "s3cret" },
    hostname: "box",
    log: quiet,
    tickMs: 60_000,
  });
  cleanup.push(portal.close, () => runtime.stop());
  return { portal, runtime };
}

describe("the connector runtime", () => {
  it("introduces itself with its manifest and which local settings are set, never their values", async () => {
    const { portal, runtime } = await setup([source("11111111-1111-4111-8111-111111111111")]);
    await runtime.start();
    await until(() => portal.messages.some((m) => m.op === "hello"));
    const hello = portal.messages.find((m) => m.op === "hello")!;
    expect(hello).toMatchObject({ protocol: 1, host: "box", local: { secret: true } });
    expect(JSON.stringify(hello)).not.toContain("s3cret");
    await until(() => runtime.connected);
  });

  it("reports items in batches, sends text as Markdown and files as files, and deletes what is gone", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const { portal, runtime } = await setup([source(id)], {
      known: [
        { externalId: "gone.md", etag: "1" },
        { externalId: "a.md", etag: "1" },
      ],
    });
    files = { "a.md": "# A\n\nAlpha.", "b.pdf": "%PDF", "c.md": "# C" };
    await runtime.start();
    const report = await runtime.sync(id);
    expect(report).toMatchObject({ status: "ok", seen: 3, changed: 3, deleted: 1, failed: 0 });

    const posts = portal.seen.filter((s) => s.method === "POST" && s.url.endsWith("/documents"));
    expect(posts.map((p) => (JSON.parse(p.body.toString()) as { documents: unknown[] }).documents.length)).toEqual([
      2, 1,
    ]);
    const content = portal.seen.filter((s) => s.url.endsWith("/content"));
    const a = content.find((s) => s.url.includes("/a.md/"))!;
    expect(a.type).toBe("application/json");
    expect(JSON.parse(a.body.toString())).toEqual({ type: "document", version: 1, markdown: "# A\n\nAlpha." });
    const b = content.find((s) => s.url.includes("/b.pdf/"))!;
    expect(b.type).toBe("application/pdf");
    expect(b.body.toString()).toBe("%PDF");
    const deleted = portal.seen.find((s) => s.url.endsWith("/documents/delete"))!;
    expect(JSON.parse(deleted.body.toString())).toEqual({ externalIds: ["gone.md"] });
    const run = portal.seen.find((s) => s.url.endsWith("/runs"))!;
    expect(JSON.parse(run.body.toString())).toMatchObject({ status: "ok", seen: 3 });
  });

  it("keeps files back where the source takes only Markdown and no document reader is there", async () => {
    const id = "22222222-2222-4222-8222-222222222222";
    const { portal, runtime } = await setup([source(id, "markdown_only")]);
    files = { "a.md": "# A", "b.pdf": "%PDF" };
    await runtime.start();
    const report = await runtime.sync(id);
    expect(report).toMatchObject({ status: "partial", failed: 1 });
    expect(report!.errors[0]).toMatchObject({ externalId: "b.pdf", message: expect.stringContaining("DOCLING_URL") });
    expect(portal.seen.some((s) => s.url.includes("/b.pdf/content"))).toBe(false);
  });

  it("answers the portal's requests over the channel and syncs when told to", async () => {
    const id = "33333333-3333-4333-8333-333333333333";
    const { portal, runtime } = await setup([source(id)]);
    files = { "a.md": "# A" };
    await runtime.start();
    await until(() => runtime.connected && portal.sockets.length === 1);
    const ws = portal.sockets[0]!;
    const results: Record<string, unknown>[] = [];
    ws.on("message", (raw) => {
      const m = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (m.op === "result") results.push(m);
    });
    ws.send(JSON.stringify({ op: "request", id: "r1", method: "test", params: { settings: {} } }));
    ws.send(JSON.stringify({ op: "request", id: "r2", method: "browse", params: { field: "folder", path: null } }));
    ws.send(
      JSON.stringify({
        op: "request",
        id: "r3",
        method: "fetch",
        params: { sourceId: id, externalId: "a.md", requestId: "44444444-4444-4444-8444-444444444444" },
      }),
    );
    ws.send(
      JSON.stringify({
        op: "request",
        id: "r4",
        method: "fetch",
        params: {
          sourceId: "55555555-5555-4555-8555-555555555555",
          externalId: "a.md",
          requestId: "44444444-4444-4444-8444-444444444444",
        },
      }),
    );
    await until(() => results.length === 4);
    const by = Object.fromEntries(results.map((r) => [r.id, r]));
    expect(by.r1).toMatchObject({ ok: true, result: { account: "memory with 6 characters" } });
    expect(by.r2).toMatchObject({ ok: true, result: { entries: [{ name: "a" }] } });
    expect(by.r3).toMatchObject({ ok: true, result: { uploaded: true } });
    expect(by.r4).toMatchObject({ ok: false, error: { code: "source_not_found" } });
    expect(
      portal.seen.find((s) => s.url === "/v1/connector/fetch/44444444-4444-4444-8444-444444444444")!.body.toString(),
    ).toBe("# A");

    ws.send(JSON.stringify({ op: "notify", event: "syncNow", sourceId: id }));
    await until(() => portal.seen.some((s) => s.url.endsWith("/runs")));
  });

  it("stops reconnecting when the portal shuts it out", async () => {
    const { portal, runtime } = await setup([source("66666666-6666-4666-8666-666666666666")]);
    await runtime.start();
    await until(() => portal.sockets.length === 1);
    portal.sockets[0]!.close(4401, "revoked");
    await until(() => runtime.closedFor === 4401);
    await new Promise((r) => setTimeout(r, 1500));
    expect(portal.sockets.length).toBe(1);
  });
});
