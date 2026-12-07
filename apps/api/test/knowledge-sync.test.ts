// Knowledge connectors sending metadata and content, an original fetched live, and connectors shut out;
// one part of the knowledge connector tests (knowledge.test.ts).
import sharp from "sharp";
import { createServer, type Server } from "node:http";
import { readdir } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { connectorPaths, type PortalMessage } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { intakeDir } from "../src/knowledge/intake.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { fakeClamd } from "./file-fixtures.js";
import { manifest } from "./knowledge-fixtures.js";

let ctx: TestContext;
const HOST_SECRET = "host-secret-0123456789-0123456789-0123456789";
let wsBase: string;
const clamd = fakeClamd();
let docling: Server;
const doclingSeen: { key: string | undefined; bytes: number; pictures: boolean }[] = [];
/** Pictures the stand-in embeds when asked for them (ADR 0398): a diagram twice and an icon. */
let embedded = "";

/** docling-serve stand-in: every file reads as the same short policy. */
function fakeDocling(): Promise<string> {
  docling = createServer((req, res) => {
    const json = (body: unknown) =>
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.method === "POST" && req.url === "/v1/convert/file/async") {
      let bytes = 0;
      let body = "";
      req.on("data", (c: Buffer) => {
        bytes += c.length;
        body += c.toString("latin1");
      });
      req.on("end", () => {
        doclingSeen.push({
          key: req.headers["x-api-key"] as string | undefined,
          bytes,
          pictures: body.includes("embedded"),
        });
        json({ task_id: "t1", task_status: "pending" });
      });
      return;
    }
    if (req.url === "/v1/status/poll/t1") return json({ task_id: "t1", task_status: "success" });
    if (req.url === "/v1/result/t1") {
      const md = "# Travel policy\n\nTravel by train where you can.";
      return json({
        status: "success",
        document: { md_content: doclingSeen.at(-1)?.pictures ? `${md}\n\n${embedded}\n\nKeep receipts.` : md },
      });
    }
    res.writeHead(404).end();
  });
  return new Promise((resolve) =>
    docling.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(docling.address() as AddressInfo).port}`)),
  );
}

beforeAll(async () => {
  const doclingUrl = await fakeDocling();
  const picture = (w: number, h: number) =>
    sharp({ create: { width: w, height: h, channels: 3, background: "#3366cc" } })
      .png()
      .toBuffer();
  const diagram = `![Image](data:image/png;base64,${(await picture(240, 160)).toString("base64")})`;
  embedded = `${diagram}\n\n![Image](data:image/png;base64,${(await picture(24, 24)).toString("base64")})\n\n${diagram}`;
  const base = loadConfig();
  const clamdSocket = await clamd.start();
  ctx = await createTestApp({
    knowledge: { ...base.knowledge, doclingUrl, doclingApiKey: "docling-key", hostSecret: HOST_SECRET, clamdSocket },
  });
  const address = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  wsBase = address.replace("http", "ws");
});
afterAll(async () => {
  await ctx.close();
  docling.close();
  clamd.stop();
});

const call = (token: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(token),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });

/** A connector as seen from the portal: answers requests with the handler it is given. */
class FakeConnector {
  readonly messages: PortalMessage[] = [];
  closed: { code: number; reason: string } | null = null;
  handler: (method: string, params: Record<string, unknown>) => Promise<unknown> = async () => ({});

  private constructor(readonly ws: WebSocket) {
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString()) as PortalMessage;
      this.messages.push(msg);
      if (msg.op === "request") {
        this.handler(msg.method, msg.params as Record<string, unknown>).then(
          (result) => this.send({ op: "result", id: msg.id, ok: true, result }),
          (err: { code?: string; message: string }) =>
            this.send({
              op: "result",
              id: msg.id,
              ok: false,
              error: { code: err.code ?? "internal", message: err.message },
            }),
        );
      }
    });
    ws.on("close", (code, reason) => (this.closed = { code, reason: reason.toString() }));
  }

  static async connect(
    token: string,
    hello: Record<string, unknown> = { manifest, local: { root: true } },
  ): Promise<FakeConnector> {
    const ws = new WebSocket(`${wsBase}${connectorPaths.channel}`, { headers: { authorization: `Bearer ${token}` } });
    await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
    const c = new FakeConnector(ws);
    c.send({ op: "hello", protocol: 1, host: "files01", ...hello });
    return c;
  }

  send(msg: unknown) {
    this.ws.send(JSON.stringify(msg));
  }

  async until(pred: () => boolean, timeout = 3000) {
    const start = Date.now();
    while (!pred()) {
      if (Date.now() - start > timeout) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 20));
    }
  }
}

async function organisation() {
  const owner = await signup(ctx.app);
  await ctx.services.sql`update tenants set knowledge_sources = true where id = ${owner.user.tenantId}`;
  return owner;
}

async function connector(token: string, name = "Files") {
  const res = await call(token, "POST", "/v1/admin/knowledge/connectors", {
    name,
    mode: "customer",
    type: "test.files",
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { connector: { id: string }; token: string };
}

describe("knowledge connectors", () => {
  it("take metadata, then only the content the portal asks for, and keep nothing but passages", async () => {
    const owner = await organisation();
    const { connector: created, token } = await connector(owner.token);
    const c = await FakeConnector.connect(token);
    await c.until(() => c.messages.some((m) => m.op === "welcome"));
    c.ws.close();

    const otherOrg = await signup(ctx.app);
    const [theirClass] = await ctx.services.sql<{ id: string }[]>`
      insert into classes (tenant_id, name, created_by) values (${otherOrg.user.tenantId}, 'Theirs', ${otherOrg.user.id}) returning id
    `;
    const foreign = await call(owner.token, "POST", "/v1/admin/knowledge/sources", {
      connectorId: created.id,
      name: "Docs",
      settings: { folder: "/docs" },
      audience: { all: false, classIds: [theirClass!.id] },
    });
    expect(foreign.json().error).toBe("class_not_found");
    expect(
      (
        await call(owner.token, "POST", "/v1/admin/knowledge/sources", {
          connectorId: created.id,
          name: "Docs",
          settings: {},
        })
      ).json().error,
    ).toBe("settings_invalid");

    const source = (
      await call(owner.token, "POST", "/v1/admin/knowledge/sources", {
        connectorId: created.id,
        name: "Docs",
        settings: { folder: "/docs" },
      })
    ).json().source;
    expect(source).toMatchObject({
      name: "Docs",
      contentPolicy: "files_allowed",
      syncEveryHours: 6,
      audience: { all: true, classIds: [] },
    });
    const strict = (
      await call(owner.token, "POST", "/v1/admin/knowledge/sources", {
        connectorId: created.id,
        name: "Legal",
        settings: { folder: "/legal" },
        contentPolicy: "markdown_only",
      })
    ).json().source;

    const config = (await call(token, "GET", connectorPaths.config)).json();
    expect(config.connector).toMatchObject({ id: created.id, mode: "customer", type: "test.files" });
    expect(config.sources.map((s: { name: string }) => s.name)).toEqual(["Docs", "Legal"]);
    expect(config.sources[0]).toMatchObject({
      settings: { folder: "/docs" },
      syncEvery: 6 * 3600,
      syncRequested: true,
    });
    expect(config.limits.fileTypes).toContain("pdf");

    const meta = (externalId: string, etag: string, extra: Record<string, unknown> = {}) => ({
      externalId,
      path: `/docs/${externalId}`,
      title: externalId,
      etag,
      ...extra,
    });
    const first = await call(token, "POST", connectorPaths.documents(source.id), {
      documents: [
        meta("travel.md", "1"),
        meta("notes.txt", "1"),
        meta("tour.mp4", "1", { contentType: "video" }),
        meta("scan.pdf", "1"),
      ],
    });
    expect(first.json()).toEqual({
      needContent: ["travel.md", "notes.txt", "scan.pdf"],
      skipped: [{ externalId: "tour.mp4", reason: "content_type_unsupported" }],
    });

    const markdown = "# Travel\n\nTake the train.\n\n## Expenses\n\nKeep receipts for every trip.";
    const stored = await call(token, "PUT", connectorPaths.content(source.id, "travel.md"), {
      type: "document",
      version: 1,
      markdown,
      language: "en",
    });
    expect(stored.json()).toEqual({ result: "stored" });
    const passages = await ctx.services.sql<{ heading: string; text: string; tsv: string }[]>`
      select c.heading, c.text, c.tsv::text from knowledge_document_chunks c join knowledge_documents d on d.id = c.document_id
      where d.source_id = ${source.id} and d.external_id = 'travel.md' order by c.seq
    `;
    expect(passages.map((p) => p.heading)).toEqual(["Travel", "Travel › Expenses"]);
    expect(passages.every((p) => p.text.startsWith("enc:"))).toBe(true);
    expect(passages[1]!.tsv).toContain("receipt");

    // Unchanged items aren't asked for again; a changed etag is.
    const again = await call(token, "POST", connectorPaths.documents(source.id), {
      documents: [meta("travel.md", "1"), meta("notes.txt", "1")],
    });
    expect(again.json().needContent).toEqual(["notes.txt"]);
    expect(
      (await call(token, "POST", connectorPaths.documents(source.id), { documents: [meta("travel.md", "2")] })).json()
        .needContent,
    ).toEqual(["travel.md"]);
    expect(
      (
        await call(token, "PUT", connectorPaths.content(source.id, "travel.md"), {
          type: "document",
          version: 1,
          markdown,
        })
      ).json().result,
    ).toBe("unchanged");

    // Files: plain text is read as it is, a PDF through Docling; neither is kept.
    const text = await ctx.app.inject({
      method: "PUT",
      url: connectorPaths.content(source.id, "notes.txt"),
      headers: { ...bearer(token), "content-type": "text/plain" },
      payload: "# Travel\n\nTake the train.\n\n## Expenses\n\nKeep receipts for every trip.",
    });
    expect(text.statusCode).toBe(202);
    const pdf = await ctx.app.inject({
      method: "PUT",
      url: connectorPaths.content(source.id, "scan.pdf"),
      headers: { ...bearer(token), "content-type": "application/pdf" },
      payload: Buffer.from("%PDF-1.7 fake"),
    });
    expect(pdf.statusCode).toBe(202);
    await ctx.services.intake.idle();
    expect(doclingSeen.at(-1)).toMatchObject({ key: "docling-key" });
    expect(await readdir(intakeDir()).catch(() => [])).toEqual([]);
    const docs = await ctx.services.sql<{ externalId: string; status: string; duplicateOf: string | null }[]>`
      select external_id, status, duplicate_of from knowledge_documents where source_id = ${source.id} order by external_id
    `;
    expect(docs.map((d) => [d.externalId, d.status])).toEqual([
      ["notes.txt", "pending"],
      ["scan.pdf", "pending"],
      ["tour.mp4", "skipped"],
      ["travel.md", "pending"],
    ]);
    // The same text twice: the later one is marked as a duplicate.
    expect(docs.find((d) => d.externalId === "notes.txt")!.duplicateOf).not.toBeNull();

    const unsupported = await ctx.app.inject({
      method: "PUT",
      url: connectorPaths.content(source.id, "tour.mp4"),
      headers: { ...bearer(token), "content-type": "application/json" },
      payload: { type: "video", version: 1, durationMs: 1, transcript: [] },
    });
    expect(unsupported.statusCode).toBe(415);
    await call(token, "POST", connectorPaths.documents(strict.id), { documents: [meta("contract.pdf", "1")] });
    const notAllowed = await ctx.app.inject({
      method: "PUT",
      url: connectorPaths.content(strict.id, "contract.pdf"),
      headers: { ...bearer(token), "content-type": "application/pdf" },
      payload: Buffer.from("%PDF"),
    });
    expect(notAllowed.json().error).toBe("files_not_allowed");

    // Another connector's source is out of reach.
    const { token: otherToken } = await connector(owner.token, "Other");
    expect((await call(otherToken, "GET", connectorPaths.state(source.id))).json().error).toBe("source_not_found");

    // Cursor (sealed), known documents, deletions, run reports.
    await call(token, "PUT", connectorPaths.state(source.id), { cursor: "delta-link?token=secret" });
    expect((await call(token, "GET", connectorPaths.state(source.id))).json()).toEqual({
      cursor: "delta-link?token=secret",
    });
    const [raw] = await ctx.services.sql<
      { cursor: string }[]
    >`select cursor from knowledge_sources where id = ${source.id}`;
    expect(raw!.cursor).toMatch(/^enc:/);
    // A new name keeps the cursor; another folder or filter drops it, so the next sync reads everything (test of 27.11.).
    const cursorOf = async () =>
      (
        await ctx.services.sql<
          { cursor: string | null }[]
        >`select cursor from knowledge_sources where id = ${source.id}`
      )[0]!.cursor;
    await call(owner.token, "PATCH", `/v1/admin/knowledge/sources/${source.id}`, { name: "Docs" });
    expect(await cursorOf()).not.toBeNull();
    await call(owner.token, "PATCH", `/v1/admin/knowledge/sources/${source.id}`, { settings: { folder: "/docs" } });
    expect(await cursorOf()).not.toBeNull();
    await call(owner.token, "PATCH", `/v1/admin/knowledge/sources/${source.id}`, { settings: { folder: "/docs/all" } });
    expect(await cursorOf()).toBeNull();
    await call(token, "PUT", connectorPaths.state(source.id), { cursor: "delta-link?token=secret" });
    expect((await call(owner.token, "POST", `/v1/admin/knowledge/sources/${source.id}/sync`, {})).statusCode).toBe(200);
    expect(await cursorOf()).not.toBeNull();
    await call(owner.token, "POST", `/v1/admin/knowledge/sources/${source.id}/sync`, { full: true });
    expect(await cursorOf()).toBeNull();
    await call(owner.token, "PATCH", `/v1/admin/knowledge/sources/${source.id}`, { settings: { folder: "/docs" } });
    await call(token, "PUT", connectorPaths.state(source.id), { cursor: "delta-link?token=secret" });
    const known = (await call(token, "GET", connectorPaths.documents(source.id))).json();
    expect(known.documents.map((d: { externalId: string }) => d.externalId)).toEqual([
      "notes.txt",
      "scan.pdf",
      "tour.mp4",
      "travel.md",
    ]);
    expect(
      (await call(token, "POST", connectorPaths.deleteDocuments(source.id), { externalIds: ["scan.pdf"] })).json(),
    ).toEqual({ deleted: 1 });
    const finishedAt = new Date().toISOString();
    await call(token, "POST", connectorPaths.runs(source.id), {
      startedAt: finishedAt,
      finishedAt,
      status: "ok",
      seen: 3,
      changed: 3,
      deleted: 1,
      failed: 0,
    });
    const listed = (await call(owner.token, "GET", "/v1/admin/knowledge/sources"))
      .json()
      .sources.find((s: { id: string }) => s.id === source.id);
    expect(listed.lastRun).toMatchObject({ status: "ok", seen: 3 });
    expect(listed.counts).toEqual({ pending: 2, skipped: 1 });
    expect((await call(token, "GET", connectorPaths.config)).json().sources[0].syncRequested).toBe(false);
  });

  it("fetch an original live for an administrator without keeping it", async () => {
    const owner = await organisation();
    const { connector: created, token } = await connector(owner.token);
    const c = await FakeConnector.connect(token);
    await c.until(() => c.messages.some((m) => m.op === "welcome"));
    const source = (
      await call(owner.token, "POST", "/v1/admin/knowledge/sources", {
        connectorId: created.id,
        name: "Docs",
        settings: { folder: "/docs" },
      })
    ).json().source;
    await call(token, "POST", connectorPaths.documents(source.id), {
      documents: [{ externalId: "a.pdf", path: "/docs/a.pdf", title: "a.pdf", etag: "1" }],
    });
    const [doc] = await ctx.services.sql<
      { id: string }[]
    >`select id from knowledge_documents where source_id = ${source.id}`;

    c.handler = async (method, params) => {
      expect(method).toBe("fetch");
      const put = await ctx.app.inject({
        method: "PUT",
        url: connectorPaths.fetchResult(params.requestId as string),
        headers: { ...bearer(token), "content-type": "application/pdf" },
        payload: Buffer.from("%PDF original"),
      });
      expect(put.statusCode).toBe(200);
      return { uploaded: true };
    };
    const original = await call(owner.token, "GET", `/v1/admin/knowledge/documents/${doc!.id}/original`);
    expect(original.statusCode).toBe(200);
    expect(original.headers["content-type"]).toBe("application/pdf");
    expect(original.body).toBe("%PDF original");
    expect(original.headers["content-disposition"]).toMatch(/^inline;/);
    // A type that could run script is never shown, only downloaded.
    c.handler = async (_method, params) => {
      await ctx.app.inject({
        method: "PUT",
        url: connectorPaths.fetchResult(params.requestId as string),
        headers: { ...bearer(token), "content-type": "text/html" },
        payload: Buffer.from("<script>steal()</script>"),
      });
      return { uploaded: true };
    };
    const html = await call(owner.token, "GET", `/v1/admin/knowledge/documents/${doc!.id}/original`);
    expect(html.headers["content-type"]).toBe("application/octet-stream");
    expect(html.headers["content-disposition"]).toMatch(/^attachment;/);
    // Nobody waits any more: a late upload is refused.
    expect(
      (await call(token, "PUT", connectorPaths.fetchResult("00000000-0000-4000-8000-000000000000"), {})).statusCode,
    ).toBe(404);
    c.ws.close();
  });

  it("are shut out when revoked or when the organisation's keys are destroyed", async () => {
    const owner = await organisation();
    const { connector: created, token } = await connector(owner.token);
    const c = await FakeConnector.connect(token);
    await c.until(() => c.messages.some((m) => m.op === "welcome"));

    await call(owner.token, "POST", `/v1/admin/knowledge/connectors/${created.id}/revoke`);
    await c.until(() => c.closed !== null);
    expect(c.closed!.code).toBe(4401);
    expect((await call(token, "GET", connectorPaths.config)).json().error).toBe("connector_revoked");

    const renewed = (await call(owner.token, "POST", `/v1/admin/knowledge/connectors/${created.id}/token`)).json();
    expect((await call(token, "GET", connectorPaths.config)).statusCode).toBe(401);
    expect((await call(renewed.token, "GET", connectorPaths.config)).statusCode).toBe(200);

    const source = (
      await call(owner.token, "POST", "/v1/admin/knowledge/sources", {
        connectorId: created.id,
        name: "Docs",
        settings: { folder: "/docs" },
      })
    ).json().source;
    await call(renewed.token, "POST", connectorPaths.documents(source.id), {
      documents: [{ externalId: "a.md", path: "/a.md", title: "a", etag: "1" }],
    });
    await call(renewed.token, "PUT", connectorPaths.content(source.id, "a.md"), {
      type: "document",
      version: 1,
      markdown: "Hello",
    });

    const destroyed = await call(owner.token, "DELETE", "/v1/admin/keys", { confirm: "destroy all data keys" });
    expect(destroyed.statusCode).toBe(200);
    const [left] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from knowledge_documents where source_id = ${source.id}`;
    expect(left!.n).toBe(0);
    expect((await call(renewed.token, "GET", connectorPaths.config)).json().error).toBe("connector_revoked");
  });
});
