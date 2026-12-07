// Knowledge connectors switched on, describing themselves and answering live, and the live search in the
// sources. The other knowledge connector tests are in knowledge-sync, -allowance, -analysis* and -files.
import sharp from "sharp";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { connectorPaths, type PortalMessage } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { ConnectorRelay } from "../src/knowledge/relay.js";
import { addUser, bearer, createTestApp, signup, waitMs, type TestContext } from "./helpers.js";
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
  it("are only for organisations the platform switched on, and only for administrators", async () => {
    const owner = await signup(ctx.app);
    const off = await call(owner.token, "GET", "/v1/admin/knowledge/connectors");
    expect(off.statusCode).toBe(409);
    expect(off.json().error).toBe("knowledge_disabled");
    expect((await call(owner.token, "GET", "/v1/me/features")).json()).toEqual({
      aiCompanion: true,
      companionNotSetUp: false,
      companionOrgMissing: null,
      platformAi: true,
      practice: true,
      languageModel: true,
      knowledgeSources: false,
      companyKnowledge: false,
      askKnowledge: false,
      companionVoice: false,
      companionOrganisationAi: true,
      placement: true,
      languageFeedback: true,
      processingRestricted: false,
    });

    await ctx.services.sql`update tenants set knowledge_sources = true where id = ${owner.user.tenantId}`;
    expect((await call(owner.token, "GET", "/v1/me/features")).json().knowledgeSources).toBe(true);
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await call(trainer.token, "GET", "/v1/admin/knowledge/connectors")).statusCode).toBe(403);
    expect((await call(trainer.token, "GET", "/v1/me/features")).json().knowledgeSources).toBe(false);
  });

  it("describe themselves on connecting; the portal then knows their settings", async () => {
    const owner = await organisation();
    const refused = await call(owner.token, "POST", "/v1/admin/knowledge/connectors", {
      name: "X",
      mode: "customer",
      type: "test.files",
      settings: { root: "/x" },
    });
    expect(refused.statusCode).toBe(400);
    const hosted = await call(owner.token, "POST", "/v1/admin/knowledge/connectors", {
      name: "X",
      mode: "hosted",
      type: "test.files",
    });
    expect(hosted.json().error).toBe("connector_not_hostable");

    const { connector: created, token } = await connector(owner.token);
    expect(token).toMatch(/^ck_/);
    let [view] = (await call(owner.token, "GET", "/v1/admin/knowledge/connectors")).json().connectors;
    expect(view).toMatchObject({
      id: created.id,
      online: false,
      manifest: null,
      tokenPrefix: token.slice(0, token.lastIndexOf("_") + 7),
    });
    // Its sources need the manifest first.
    expect(
      (
        await call(owner.token, "POST", "/v1/admin/knowledge/sources", {
          connectorId: created.id,
          name: "Docs",
          settings: { folder: "/docs" },
        })
      ).json().error,
    ).toBe("connector_not_ready");

    const c = await FakeConnector.connect(token);
    await c.until(() => c.messages.some((m) => m.op === "welcome"));
    [view] = (await call(owner.token, "GET", "/v1/admin/knowledge/connectors")).json().connectors;
    expect(view).toMatchObject({
      online: true,
      version: "1.0.0",
      hostname: "files01",
      localStatus: { root: true },
      missing: [],
    });
    expect(view.manifest.id).toBe("test.files");

    // Another kind under this token, an invalid hello, no hello: closed.
    const wrong = await FakeConnector.connect(token, { manifest: { ...manifest, id: "test.other" }, local: {} });
    await wrong.until(() => wrong.closed !== null);
    expect(wrong.closed!.code).toBe(4409);
    const invalid = await FakeConnector.connect(token, { manifest: { ...manifest, settings: [{ key: "bad key" }] } });
    await invalid.until(() => invalid.closed !== null);
    expect(invalid.closed!.code).toBe(4422);
    const old = await FakeConnector.connect(token, { manifest, protocol: 99 });
    await old.until(() => old.closed !== null);
    expect(old.closed!.code).toBe(4426);
    c.ws.close();

    const bad = new WebSocket(`${wsBase}${connectorPaths.channel}`, { headers: { authorization: "Bearer ck_nope" } });
    const status = await new Promise<number>((resolve) =>
      bad.once("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0)).once("error", () => resolve(0)),
    );
    expect(status).toBe(401);
  });

  it("answer tests and browsing live, also through another API node", async () => {
    const owner = await organisation();
    const { connector: created, token } = await connector(owner.token);
    expect(
      (await call(owner.token, "POST", `/v1/admin/knowledge/connectors/${created.id}/test`, {})).json().error,
    ).toBe("connector_offline");

    const c = await FakeConnector.connect(token);
    await c.until(() => c.messages.some((m) => m.op === "welcome"));
    c.handler = async (method, params) => {
      if (method === "test") return { account: "files01" };
      if (method === "browse") {
        if (params.path === "/etc") throw Object.assign(new Error("outside"), { code: "path_outside_root" });
        return {
          path: params.path,
          entries: [{ name: "Policies", path: "/docs/Policies", kind: "folder", hasChildren: true }],
        };
      }
      return {};
    };
    expect((await call(owner.token, "POST", `/v1/admin/knowledge/connectors/${created.id}/test`, {})).json()).toEqual({
      account: "files01",
    });
    const listed = await call(owner.token, "POST", `/v1/admin/knowledge/connectors/${created.id}/browse`, {
      field: "folder",
      path: "/docs",
    });
    expect(listed.json().entries[0].name).toBe("Policies");
    const outside = await call(owner.token, "POST", `/v1/admin/knowledge/connectors/${created.id}/browse`, {
      field: "folder",
      path: "/etc",
    });
    expect(outside.statusCode).toBe(422);
    expect(outside.json().error).toBe("path_outside_root");
    expect(
      (
        await call(owner.token, "POST", `/v1/admin/knowledge/connectors/${created.id}/browse`, {
          field: "nope",
          path: null,
        })
      ).statusCode,
    ).toBe(400);

    // A second node reaches the connector through Redis.
    const other = new ConnectorRelay(ctx.services.redis.duplicate(), ctx.services.redis.duplicate());
    expect(await other.call(created.id, "test", { settings: {} })).toEqual({ account: "files01" });
    other.close();

    c.ws.close();
    await c.until(() => c.closed !== null);
    // The server notices the closed channel by itself: ask until it does, not after a fixed time (ADR 0518).
    const test = () => call(owner.token, "POST", `/v1/admin/knowledge/connectors/${created.id}/test`, {});
    await expect.poll(async () => (await test()).statusCode, { timeout: waitMs(5000) }).toBe(503);
    const offline = await test();
    expect(offline.statusCode).toBe(503);
    expect(offline.json().error).toBe("connector_offline");
  });
});

describe("live search in the sources", () => {
  it("asks every source that can search, says what the portal holds, and is for administrators only", async () => {
    const owner = await organisation();
    const { connector: created, token } = await connector(owner.token);
    const c = await FakeConnector.connect(token, {
      manifest: { ...manifest, capabilities: { ...manifest.capabilities, query: true } },
      local: { root: true },
    });
    await c.until(() => c.messages.some((m) => m.op === "welcome"));
    const source = (
      await call(owner.token, "POST", "/v1/admin/knowledge/sources", {
        connectorId: created.id,
        name: "Docs",
        settings: { folder: "/docs" },
      })
    ).json().source;
    await ctx.services.sql`
      insert into knowledge_documents (tenant_id, source_id, external_id, path, title, etag, status)
      values (${owner.user.tenantId}, ${source.id}, 'docs/a.md', '/docs/a.md', 'a.md', '1', 'ready')
    `;
    let asked: Record<string, unknown> | null = null;
    c.handler = async (method, params) => {
      if (method !== "query") return {};
      asked = params;
      return {
        hits: [
          {
            externalId: "docs/a.md",
            title: "a.md",
            path: "/docs/a.md",
            link: null,
            snippet: "travel by rail",
            modifiedAt: null,
          },
          {
            externalId: "docs/new.md",
            title: "new.md",
            path: "/docs/new.md",
            link: null,
            snippet: null,
            modifiedAt: null,
          },
        ],
      };
    };
    const res = await call(owner.token, "POST", "/v1/admin/knowledge/live-search", { q: "travel" });
    expect(res.statusCode).toBe(200);
    expect(res.json().sources).toEqual([
      {
        sourceId: source.id,
        name: "Docs",
        error: null,
        detail: null,
        hits: [
          expect.objectContaining({
            externalId: "docs/a.md",
            snippet: "travel by rail",
            document: { id: expect.any(String), status: "ready" },
          }),
          expect.objectContaining({ externalId: "docs/new.md", document: null }),
        ],
      },
    ]);
    expect(asked).toMatchObject({ sourceId: source.id, q: "travel", limit: 10 });

    // A source that says no names its reason, e.g. what Microsoft answered to the sign-in, without the
    // token or the signed link the connector's message quoted.
    c.handler = async () => {
      throw Object.assign(
        new Error(
          "Microsoft sign-in failed: AADSTS90002 at https://login.example.com/token?code=abc123&sig=Zm9v with Bearer eyJhbGciOiJIUzI1NiJ9.eyJ4IjoxfQ.c2ln",
        ),
        { code: "source_denied" },
      );
    };
    const denied = (await call(owner.token, "POST", "/v1/admin/knowledge/live-search", { q: "travel" })).json();
    expect(denied.sources[0]).toMatchObject({
      error: "source_denied",
      detail: "Microsoft sign-in failed: AADSTS90002 at https://login.example.com/token with Bearer [removed]",
      hits: [],
    });

    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await call(trainer.token, "POST", "/v1/admin/knowledge/live-search", { q: "travel" })).statusCode).toBe(
      403,
    );

    c.ws.close();
    await c.until(() => c.closed !== null);
    const search = async () =>
      (await call(owner.token, "POST", "/v1/admin/knowledge/live-search", { q: "travel" })).json();
    await expect
      .poll(async () => (await search()).sources[0]?.error, { timeout: waitMs(5000) })
      .toBe("connector_offline");
    const offline = await search();
    expect(offline.sources[0]).toMatchObject({ error: "connector_offline", detail: null, hits: [] });
  });
});
