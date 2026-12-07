// Connectors the portal runs, the platform's allowance and limits for knowledge, and a connector's large file
// in parts; one part of the knowledge connector tests (knowledge.test.ts).
import { createHash } from "node:crypto";
import sharp from "sharp";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectorPaths } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { fakeClamd } from "./file-fixtures.js";

let ctx: TestContext;
const HOST_SECRET = "host-secret-0123456789-0123456789-0123456789";
// oxlint-disable-next-line eslint/no-unused-vars -- the hook sets it for the connectors' channel, which this part doesn't open.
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

describe("connectors the portal runs", () => {
  it("keep their credentials sealed in the portal and get them only through the connector host", async () => {
    const owner = await organisation();
    const missing = await call(owner.token, "POST", "/v1/admin/knowledge/connectors", {
      name: "S3",
      mode: "hosted",
      type: "academy.s3",
      settings: { accessKeyId: "AKIA1" },
    });
    expect(missing.json().error).toBe("settings_invalid");
    const created = await call(owner.token, "POST", "/v1/admin/knowledge/connectors", {
      name: "S3",
      mode: "hosted",
      type: "academy.s3",
      settings: { accessKeyId: "AKIA1", secretAccessKey: "very-secret", endpoint: "https://s3.example.com" },
    });
    expect(created.statusCode).toBe(201);
    const view = created.json().connector;
    expect(view).toMatchObject({ mode: "hosted", type: "academy.s3", secretsSet: ["secretAccessKey"], missing: [] });
    expect(view.settings).toEqual({
      accessKeyId: "AKIA1",
      endpoint: "https://s3.example.com",
      region: "eu-central-1",
      pathStyle: false,
    });
    expect(JSON.stringify(view)).not.toContain("very-secret");
    const [raw] = await ctx.services.sql<
      { secrets: { $enc: string } }[]
    >`select secrets from knowledge_connectors where id = ${view.id}`;
    expect(raw!.secrets.$enc).toMatch(/^enc:/);

    // An empty secret keeps the one set.
    const patched = await call(owner.token, "PATCH", `/v1/admin/knowledge/connectors/${view.id}`, {
      settings: { secretAccessKey: "", region: "eu-west-1" },
    });
    expect(patched.json().connector).toMatchObject({
      secretsSet: ["secretAccessKey"],
      settings: { region: "eu-west-1" },
    });

    const host = { authorization: `Bearer ${HOST_SECRET}` };
    const listed = await ctx.app.inject({ method: "GET", url: connectorPaths.hosted, headers: host });
    expect(listed.json().connectors).toContainEqual({ id: view.id, type: "academy.s3" });
    expect(
      (await ctx.app.inject({ method: "GET", url: connectorPaths.hosted, headers: { authorization: "Bearer nope" } }))
        .statusCode,
    ).toBe(401);
    const config = await ctx.app.inject({
      method: "GET",
      url: connectorPaths.config,
      headers: { ...host, "x-connector-id": view.id },
    });
    expect(config.json().settings).toMatchObject({
      accessKeyId: "AKIA1",
      secretAccessKey: "very-secret",
      region: "eu-west-1",
    });

    // The host's secret opens hosted connectors only.
    const { connector: customer } = await connector(owner.token);
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: connectorPaths.config,
          headers: { ...host, "x-connector-id": customer.id },
        })
      ).statusCode,
    ).toBe(401);
    // At the organisation, the same kind keeps its credentials local: the portal sets only the rest.
    const local = await call(owner.token, "POST", "/v1/admin/knowledge/connectors", {
      name: "S3 here",
      mode: "customer",
      type: "academy.s3",
      settings: { endpoint: "https://minio.internal" },
    });
    expect(local.json().connector).toMatchObject({ missing: ["accessKeyId", "secretAccessKey"], secretsSet: [] });
    expect(
      (
        await call(owner.token, "POST", "/v1/admin/knowledge/connectors", {
          name: "X",
          mode: "customer",
          type: "academy.s3",
          settings: { secretAccessKey: "x" },
        })
      ).json().error,
    ).toBe("settings_invalid");
    expect((await call(owner.token, "GET", "/v1/admin/knowledge/catalog")).json()).toMatchObject({ hosting: true });
  });
});

describe("knowledge allowance and limits", () => {
  /** The platform's allowance, written the way the admin console writes it: withdrawn, it switches the sources off. */
  const allow = (tenantId: string, enabled: boolean) =>
    ctx.services
      .sql`update tenants set knowledge_allowed = ${enabled}, knowledge_sources = knowledge_sources and ${enabled} where id = ${tenantId}`;

  it("are allowed by the platform and switched on by the organisation", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    expect((await call(owner.token, "GET", "/v1/knowledge/settings")).json()).toMatchObject({
      allowed: false,
      active: false,
      usage: { documents: 0, storageBytes: 0, fileReadsToday: 0 },
    });
    expect((await call(owner.token, "PUT", "/v1/knowledge/settings", { active: true })).json().error).toBe(
      "knowledge_not_allowed",
    );

    await allow(tenantId, true);
    expect((await call(owner.token, "GET", "/v1/knowledge/settings")).json()).toMatchObject({
      allowed: true,
      active: false,
    });
    expect((await call(owner.token, "GET", "/v1/me/features")).json().knowledgeSources).toBe(false);
    expect((await call(owner.token, "PUT", "/v1/knowledge/settings", { active: true })).json()).toMatchObject({
      allowed: true,
      active: true,
    });
    expect((await call(owner.token, "GET", "/v1/me/features")).json().knowledgeSources).toBe(true);

    // Only administrators switch; withdrawing the allowance switches them off.
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await call(trainer.token, "PUT", "/v1/knowledge/settings", { active: false })).statusCode).toBe(403);
    await allow(tenantId, false);
    expect((await call(owner.token, "GET", "/v1/knowledge/settings")).json()).toMatchObject({
      allowed: false,
      active: false,
    });
    expect((await call(owner.token, "GET", "/v1/admin/knowledge/connectors")).json().error).toBe("knowledge_disabled");
  });

  it("read the plan with its add-ons in the organisation's own transaction", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    // Add-ons given with a plan by hand read the add-on catalogue (ADR 0412) …
    await ctx.services
      .sql`insert into organisation_plans (tenant_id, plan, note, addons) values (${tenantId}, 'business', 'Vertrag', '{"storage_100gb": 1}')`;
    expect((await call(owner.token, "GET", "/v1/knowledge/settings")).statusCode).toBe(200);
    // … and a subscription reads its running add-ons (ADR 0415).
    await ctx.services.sql`delete from organisation_plans where tenant_id = ${tenantId}`;
    await ctx.services
      .sql`insert into organisation_subscriptions (tenant_id, plan, interval, amount_cents, currency, status) values (${tenantId}, 'pro', 'month', 19900, 'eur', 'active')`;
    expect((await call(owner.token, "GET", "/v1/knowledge/settings")).statusCode).toBe(200);
  });

  it("keep each organisation within the limits the platform sets", async () => {
    const owner = await organisation();
    const tenantId = owner.user.tenantId;
    // The limits as the admin console sets them; null: the server's default.
    const limits = (l: { documents?: number; storageMb?: number; fileReadsPerDay?: number }) => ctx.services.sql`
      update tenants set knowledge_max_documents = ${l.documents ?? null}, knowledge_max_storage_mb = ${l.storageMb ?? null}, knowledge_max_file_reads = ${l.fileReadsPerDay ?? null}
      where id = ${tenantId}`;
    await limits({ documents: 2, fileReadsPerDay: 1 });

    const { connector: created, token } = await connector(owner.token);
    // The source directly: the test connector never says hello, so the portal has no manifest to check settings with.
    const source = (
      await ctx.services.sql<{ id: string }[]>`
      insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${created.id}, 'Docs', '{"folder": "/docs"}') returning id
    `
    )[0]!;
    const meta = (externalId: string, etag = "1") => ({
      externalId,
      path: `/docs/${externalId}`,
      title: externalId,
      etag,
    });
    const status = async (externalId: string) =>
      (
        await ctx.services.sql<{ status: string; statusReason: string | null; etag: string }[]>`
        select status, status_reason, etag from knowledge_documents where source_id = ${source.id} and external_id = ${externalId}
      `
      )[0];

    // Documents: two fit; the third waits, marked, and is offered again (empty etag).
    const first = (
      await call(token, "POST", connectorPaths.documents(source.id), {
        documents: [meta("a.pdf"), meta("b.pdf"), meta("c.md")],
      })
    ).json();
    expect(first.needContent).toEqual(["a.pdf", "b.pdf"]);
    expect(await status("c.md")).toEqual({ status: "skipped", statusReason: "limit_documents", etag: "" });

    // Files the document reader takes: one a day here.
    const file = (externalId: string) =>
      ctx.app.inject({
        method: "PUT",
        url: connectorPaths.content(source.id, externalId),
        headers: { ...bearer(token), "content-type": "application/pdf" },
        payload: Buffer.from("%PDF-1.7 fake"),
      });
    expect((await file("a.pdf")).statusCode).toBe(202);
    await ctx.services.intake.idle();
    const refused = await file("b.pdf");
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe("limit_reached");
    expect(await status("b.pdf")).toEqual({ status: "skipped", statusReason: "limit_file_reads", etag: "" });

    // Storage: with the limit raised for documents, the third comes in, but its passages don't fit.
    await limits({ documents: 10, storageMb: 1, fileReadsPerDay: 1 });
    expect(
      (await call(token, "POST", connectorPaths.documents(source.id), { documents: [meta("c.md")] })).json()
        .needContent,
    ).toEqual(["c.md"]);
    await ctx.services
      .sql`update knowledge_documents set stored_bytes = ${1024 * 1024} where source_id = ${source.id} and external_id = 'a.pdf'`;
    const stored = await call(token, "PUT", connectorPaths.content(source.id, "c.md"), {
      type: "document",
      version: 1,
      markdown: "# Travel\n\nTake the train.",
    });
    expect(stored.json()).toEqual({ result: "empty" });
    expect(await status("c.md")).toMatchObject({ status: "skipped", statusReason: "limit_storage" });

    const settings = (await call(owner.token, "GET", "/v1/knowledge/settings")).json();
    expect(settings).toMatchObject({
      limits: { documents: 10, storageMb: 1, fileReadsPerDay: 1 },
      usage: { documents: 1, storageBytes: 1024 * 1024, fileReadsToday: 1 },
    });
  });
});

describe("a connector's large file in parts (ADR 0475)", () => {
  it("takes the parts under the connector's token only and reads the file once whole", async () => {
    const owner = await organisation();
    const tenantId = owner.user.tenantId;
    const { connector: created, token } = await connector(owner.token);
    const source = (
      await ctx.services.sql<{ id: string }[]>`
      insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${created.id}, 'Docs', '{"folder": "/docs"}') returning id
    `
    )[0]!;
    await call(token, "POST", connectorPaths.documents(source.id), {
      documents: [{ externalId: "log.csv", path: "/docs/log.csv", title: "log.csv", etag: "1" }],
    });
    const rows = Array.from({ length: 3000 }, (_, i) => `T2026-${String(i).padStart(4, "0")}-E01;A-${i % 7};ok`);
    const content = Buffer.from(`Ereignis;Anlage;Notiz\n${rows.join("\n")}\n`);
    const sha256 = createHash("sha256").update(content).digest("hex");
    const path = connectorPaths.contentParts(source.id, "log.csv");
    const send = (who: string, method: "POST" | "PUT" | "GET", payload?: unknown, offset?: number) =>
      ctx.app.inject({
        method,
        url: `${path}${offset === undefined ? "" : `?offset=${offset}`}`,
        headers: {
          ...bearer(who),
          ...(Buffer.isBuffer(payload) ? { "content-type": "application/octet-stream" } : {}),
        },
        ...(payload !== undefined ? { payload: payload as object } : {}),
      });
    // A person's sign-in is no connector's.
    expect((await send(owner.token, "POST", { size: content.length, sha256 })).statusCode).toBe(401);
    expect((await send(token, "POST", { size: content.length, sha256 })).json().parts.received).toBe(0);
    const third = Math.floor(content.length / 3);
    await send(token, "PUT", content.subarray(0, third), 0);
    // Announced again after a stop: it goes on where it stood.
    expect((await send(token, "POST", { size: content.length, sha256 })).json().parts.received).toBe(third);
    const last = await send(token, "PUT", content.subarray(third), third);
    expect(last.json()).toMatchObject({ result: "reading", parts: { done: true } });
    await ctx.services.intake.idle();
    const [d] = await ctx.services.sql<{ status: string; passages: number }[]>`
      select status, (select count(*)::int from knowledge_document_chunks c where c.document_id = d.id) as passages
      from knowledge_documents d where source_id = ${source.id} and external_id = 'log.csv'
    `;
    expect(d!.status).toBe("pending");
    expect(d!.passages).toBeGreaterThan(1);
  });
});
