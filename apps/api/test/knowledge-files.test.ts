// Knowledge files read only when they are what their names say: pictures, recordings and films, and the
// malware scan; one part of the knowledge connector tests (knowledge.test.ts).
import sharp from "sharp";
import { createServer, type Server } from "node:http";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectorPaths } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { forgetFileLimits } from "../src/knowledge/file-check.js";
import { pictureDescriber } from "../src/knowledge/describe.js";
import { intakeDir } from "../src/knowledge/intake.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { EICAR, fakeClamd, png, wav, zip } from "./file-fixtures.js";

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

describe("knowledge allowance and limits", () => {
  it("read a file only when its bytes are what its name says, within the platform's limits (ADR 0393)", async () => {
    const owner = await organisation();
    const tenantId = owner.user.tenantId;
    const { connector: created, token } = await connector(owner.token);
    const source = (
      await ctx.services.sql<{ id: string }[]>`
      insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${created.id}, 'Docs', '{"folder": "/docs"}') returning id
    `
    )[0]!;
    const names = ["setup.docx", "chart.png", "policy.docx", "notes.md"];
    expect(
      (
        await call(token, "POST", connectorPaths.documents(source.id), {
          documents: names.map((n) => ({ externalId: n, path: `/docs/${n}`, title: n, etag: "1" })),
        })
      ).json().needContent,
    ).toEqual(names);
    const put = (externalId: string, payload: Buffer) =>
      ctx.app.inject({
        method: "PUT",
        url: connectorPaths.content(source.id, externalId),
        headers: { ...bearer(token), "content-type": "application/octet-stream" },
        payload,
      });
    const status = async (externalId: string) =>
      (
        await ctx.services.sql<{ status: string; statusReason: string | null }[]>`
        select status, status_reason from knowledge_documents where source_id = ${source.id} and external_id = ${externalId}
      `
      )[0];
    const reads = async () =>
      (
        await ctx.services.sql<
          { files: number }[]
        >`select files from knowledge_file_reads where tenant_id = ${tenantId}`
      )[0]?.files ?? 0;

    // A program called a Word file is refused before Docling sees it, and isn't counted as a file read.
    const program = await put(
      "setup.docx",
      Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]), Buffer.alloc(64)]),
    );
    expect(program.statusCode).toBe(415);
    expect(program.json().error).toBe("file_type_unsupported");
    expect(await status("setup.docx")).toEqual({ status: "skipped", statusReason: "file_type_mismatch" });
    // A picture beyond the platform's pixel limit, set as the admin console sets it.
    await ctx.services
      .sql`insert into platform_settings (key, value) values ('knowledgeFiles', ${ctx.services.sql.json({ maxImageMegapixels: 1 })})
      on conflict (key) do update set value = excluded.value`;
    forgetFileLimits();
    try {
      const picture = await put("chart.png", png(2000, 2000));
      expect(picture.statusCode).toBe(413);
      expect(await status("chart.png")).toEqual({ status: "skipped", statusReason: "image_too_large" });
    } finally {
      await ctx.services.sql`delete from platform_settings where key = 'knowledgeFiles'`;
      forgetFileLimits();
    }
    expect(await reads()).toBe(0);
    // A real Word file and a text go through.
    const word = zip([
      { name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
      { name: "word/document.xml", data: Buffer.from("<w:document/>") },
    ]);
    expect((await put("policy.docx", word)).statusCode).toBe(202);
    expect((await put("notes.md", Buffer.from("# Notes\n\nTake the train."))).statusCode).toBe(202);
    await ctx.services.intake.idle();
    expect(await reads()).toBe(1);
    expect((await status("policy.docx"))!.status).not.toBe("skipped");
    expect(await readdir(intakeDir()).catch(() => [])).toEqual([]);
  });
  it("describe the pictures of a document and of a picture file by the organisation's model (ADR 0398)", async () => {
    const owner = await organisation();
    const tenantId = owner.user.tenantId;
    const { connector: created, token } = await connector(owner.token);
    const source = (
      await ctx.services.sql<{ id: string }[]>`
      insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${created.id}, 'Docs', '{"folder": "/docs"}') returning id
    `
    )[0]!;
    const names = ["process.docx", "flow.png", "plain.docx"];
    await call(token, "POST", connectorPaths.documents(source.id), {
      documents: names.map((n) => ({ externalId: n, path: `/docs/${n}`, title: n, etag: "1" })),
    });
    const put = (externalId: string, payload: Buffer) =>
      ctx.app.inject({
        method: "PUT",
        url: connectorPaths.content(source.id, externalId),
        headers: { ...bearer(token), "content-type": "application/octet-stream" },
        payload,
      });
    const text = async (externalId: string) => {
      const chunks = await ctx.services.sql<{ text: string }[]>`
        select k.text from knowledge_document_chunks k join knowledge_documents d on d.id = k.document_id
        where d.source_id = ${source.id} and d.external_id = ${externalId} order by k.seq
      `;
      return (
        await Promise.all(
          chunks.map((c) =>
            ctx.services.keyring.decrypt(ctx.services.sql as never, tenantId, "knowledge_document_chunks.text", c.text),
          ),
        )
      ).join("\n");
    };
    const word = zip([
      { name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
      { name: "word/document.xml", data: Buffer.from("<w:document/>") },
    ]);
    const described = async () =>
      (
        await ctx.services.sql<
          { n: number }[]
        >`select count(*)::int as n from ai_usage where tenant_id = ${tenantId} and feature = 'knowledge_picture'`
      )[0]!.n;

    ctx.services.intake.describePicturesWith(pictureDescriber(ctx.services.ai, { warn() {} }));
    try {
      expect((await put("process.docx", word)).statusCode).toBe(202);
      await ctx.services.intake.idle();
      expect(doclingSeen.at(-1)!.pictures).toBe(true);
      const doc = await text("process.docx");
      // The diagram once (it stood there twice), the icon left out, the text around it kept.
      expect(doc.match(/Picture \(diagram\): A process diagram with three steps \(1 picture\)\./g)).toHaveLength(2);
      expect(doc).toContain("Text in the picture: Request → Approve → Pay");
      expect(doc).toContain("Keep receipts.");
      expect(doc).not.toContain("base64");
      expect(await described()).toBe(1);

      // A picture file: what it shows comes first; Docling reads its text without embedding pictures.
      const flow = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#ffffff" } })
        .png()
        .toBuffer();
      expect((await put("flow.png", flow)).statusCode).toBe(202);
      await ctx.services.intake.idle();
      expect(doclingSeen.at(-1)!.pictures).toBe(false);
      expect((await text("flow.png")).startsWith("> Picture (diagram): A process diagram")).toBe(true);
      expect(await described()).toBe(2);
    } finally {
      ctx.services.intake.describePicturesWith(null);
    }
    // Without a describer: pictures are asked for embedded only to tell icons and logos from knowledge
    // (ADR 0529); nothing is described, and none of them is kept in the text.
    expect((await put("plain.docx", word)).statusCode).toBe(202);
    await ctx.services.intake.idle();
    expect(doclingSeen.at(-1)!.pictures).toBe(true);
    expect(await text("plain.docx")).not.toContain("Picture");
    expect(await text("plain.docx")).not.toContain("base64");
  });

  it("take recordings as what was said, heard by the organisation's own speech recognition (ADR 0399; ffmpeg)", async () => {
    const owner = await organisation();
    const tenantId = owner.user.tenantId;
    const { connector: created, token } = await connector(owner.token);
    const source = (
      await ctx.services.sql<{ id: string }[]>`
      insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${created.id}, 'Calls', '{"folder": "/calls"}') returning id
    `
    )[0]!;
    const names = ["onboarding.wav", "fake.wav", "unheard.wav", "transcribed.mp3"];
    await call(token, "POST", connectorPaths.documents(source.id), {
      documents: names.map((n) => ({ externalId: n, path: `/calls/${n}`, title: n, etag: "1" })),
    });
    const put = (externalId: string, payload: Buffer) =>
      ctx.app.inject({
        method: "PUT",
        url: connectorPaths.content(source.id, externalId),
        headers: { ...bearer(token), "content-type": "application/octet-stream" },
        payload,
      });
    const status = async (externalId: string) =>
      (
        await ctx.services.sql<{ status: string; statusReason: string | null; language: string | null }[]>`
        select status, status_reason, language from knowledge_documents where source_id = ${source.id} and external_id = ${externalId}
      `
      )[0];
    const text = async (externalId: string) => {
      const chunks = await ctx.services.sql<{ heading: string; text: string }[]>`
        select k.heading, k.text from knowledge_document_chunks k join knowledge_documents d on d.id = k.document_id
        where d.source_id = ${source.id} and d.external_id = ${externalId} order by k.seq
      `;
      return (
        await Promise.all(
          chunks.map(
            async (c) =>
              `${c.heading}: ${await ctx.services.keyring.decrypt(ctx.services.sql as never, tenantId, "knowledge_document_chunks.text", c.text)}`,
          ),
        )
      ).join("\n");
    };

    const heard: string[] = [];
    ctx.services.intake.transcribeRecordingsWith(async (t, audioPath) => {
      heard.push(`${t}:${audioPath.endsWith(".mp3")}`);
      return { segments: [{ startMs: 0, endMs: 900, text: "Welcome, here is how expenses work." }], language: "en" };
    });
    try {
      expect((await put("onboarding.wav", wav(1))).statusCode).toBe(202);
      // A text called a recording is refused before anything opens it.
      expect((await put("fake.wav", Buffer.from("not sound at all"))).statusCode).toBe(415);
      await ctx.services.intake.idle();
    } finally {
      ctx.services.intake.transcribeRecordingsWith(null);
    }
    // Its sound went to the speech recognition as MP3, and what was said became a passage with its time.
    expect(heard).toEqual([`${tenantId}:true`]);
    expect(await status("onboarding.wav")).toMatchObject({ status: "pending", language: "en" });
    expect(await text("onboarding.wav")).toBe("onboarding.wav › 00:00: Welcome, here is how expenses work.");
    expect(await status("fake.wav")).toMatchObject({ status: "skipped", statusReason: "file_type_mismatch" });
    // Without the organisation's own speech recognition it isn't heard at all.
    expect((await put("unheard.wav", wav(1))).statusCode).toBe(202);
    await ctx.services.intake.idle();
    expect(await status("unheard.wav")).toMatchObject({ status: "skipped", statusReason: "no_speech_recognition" });
    // A connector that transcribed a recording itself sends what was said.
    const sent = await call(token, "PUT", connectorPaths.content(source.id, "transcribed.mp3"), {
      type: "audio",
      version: 1,
      durationMs: 5000,
      transcript: [{ startMs: 0, endMs: 5000, text: "Travel by train." }],
    });
    expect(sent.json()).toEqual({ result: "stored" });
    expect(await text("transcribed.mp3")).toBe("transcribed.mp3 › 00:00: Travel by train.");
    expect(await readdir(intakeDir()).catch(() => [])).toEqual([]);
  });

  it("take films as what is said and what is seen, nothing of the film kept (ADR 0399; ffmpeg)", async () => {
    const owner = await organisation();
    const tenantId = owner.user.tenantId;
    const { connector: created, token } = await connector(owner.token);
    const source = (
      await ctx.services.sql<{ id: string }[]>`
      insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${created.id}, 'Films', '{"folder": "/films"}') returning id
    `
    )[0]!;
    await call(token, "POST", connectorPaths.documents(source.id), {
      documents: ["demo.mp4", "silent.mp4"].map((n) => ({ externalId: n, path: `/films/${n}`, title: n, etag: "1" })),
    });
    // A two-second film with sound, made by ffmpeg's test source (not through the portal's guarded runner).
    const dir = await mkdtemp(join(tmpdir(), "film-"));
    const film = join(dir, "demo.mp4");
    const made = spawnSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc=duration=2:size=320x240:rate=5",
      "-f",
      "lavfi",
      "-i",
      "sine=duration=2",
      "-shortest",
      "-pix_fmt",
      "yuv420p",
      film,
    ]);
    expect(made.status).toBe(0);
    const bytes = await readFile(film);
    await rm(dir, { recursive: true, force: true });
    const put = (externalId: string) =>
      ctx.app.inject({
        method: "PUT",
        url: connectorPaths.content(source.id, externalId),
        headers: { ...bearer(token), "content-type": "application/octet-stream" },
        payload: bytes,
      });
    const text = async (externalId: string) => {
      const chunks = await ctx.services.sql<{ text: string }[]>`
        select k.text from knowledge_document_chunks k join knowledge_documents d on d.id = k.document_id
        where d.source_id = ${source.id} and d.external_id = ${externalId} order by k.seq
      `;
      return (
        await Promise.all(
          chunks.map((c) =>
            ctx.services.keyring.decrypt(ctx.services.sql as never, tenantId, "knowledge_document_chunks.text", c.text),
          ),
        )
      ).join("\n");
    };

    ctx.services.intake.describePicturesWith(pictureDescriber(ctx.services.ai, { warn() {} }));
    ctx.services.intake.transcribeRecordingsWith(async () => ({
      segments: [{ startMs: 0, endMs: 2000, text: "This is the order screen." }],
      language: "en",
    }));
    try {
      expect((await put("demo.mp4")).statusCode).toBe(202);
      await ctx.services.intake.idle();
    } finally {
      ctx.services.intake.describePicturesWith(null);
      ctx.services.intake.transcribeRecordingsWith(null);
    }
    const demo = await text("demo.mp4");
    expect(demo).toContain("This is the order screen.");
    // One still (a two-second film gives one), described like a picture.
    expect(demo).toContain("> Seen (diagram): A process diagram with three steps (1 picture).");
    // Neither a describer nor a transcriber: not read.
    expect((await put("silent.mp4")).statusCode).toBe(202);
    await ctx.services.intake.idle();
    const [silent] = await ctx.services.sql<
      { statusReason: string }[]
    >`select status_reason from knowledge_documents where source_id = ${source.id} and external_id = 'silent.mp4'`;
    expect(silent!.statusReason).toBe("no_speech_recognition");
    expect(await readdir(intakeDir()).catch(() => [])).toEqual([]);
  });

  it("scan every file for malware before reading it, and wait while the scanner is away (ADR 0394)", async () => {
    const owner = await organisation();
    const tenantId = owner.user.tenantId;
    const { connector: created, token } = await connector(owner.token);
    const source = (
      await ctx.services.sql<{ id: string }[]>`
      insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${created.id}, 'Docs', '{"folder": "/docs"}') returning id
    `
    )[0]!;
    const names = ["eicar.txt", "later.txt", "clean.txt"];
    await call(token, "POST", connectorPaths.documents(source.id), {
      documents: names.map((n) => ({ externalId: n, path: `/docs/${n}`, title: n, etag: "1" })),
    });
    const put = (externalId: string, payload: string) =>
      ctx.app.inject({
        method: "PUT",
        url: connectorPaths.content(source.id, externalId),
        headers: { ...bearer(token), "content-type": "text/plain" },
        payload,
      });
    const status = async (externalId: string) =>
      (
        await ctx.services.sql<{ status: string; statusReason: string | null; etag: string }[]>`
        select status, status_reason, etag from knowledge_documents where source_id = ${source.id} and external_id = ${externalId}
      `
      )[0];

    const scanned = clamd.state.scanned;
    expect((await put("eicar.txt", EICAR)).statusCode).toBe(202);
    await ctx.services.intake.idle();
    expect(await status("eicar.txt")).toMatchObject({ status: "failed", statusReason: "malware_found" });
    const [logged] = await ctx.services.sql<
      { action: string }[]
    >`select action from audit_log where tenant_id = ${tenantId} and action = 'knowledge.document_malware'`;
    expect(logged).toBeDefined();
    const [chunks] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from knowledge_document_chunks k join knowledge_documents d on d.id = k.document_id where d.source_id = ${source.id} and d.external_id = 'eicar.txt'
    `;
    expect(chunks!.n).toBe(0);

    // The scanner away: the file isn't read, and the connector is asked for it again (empty etag).
    clamd.state.down = true;
    try {
      expect((await put("later.txt", "# Later\n\nRead me once the scanner is back.")).statusCode).toBe(202);
      await ctx.services.intake.idle();
    } finally {
      clamd.state.down = false;
    }
    expect(await status("later.txt")).toEqual({
      status: "awaiting_content",
      statusReason: "scanner_unavailable",
      etag: "",
    });

    expect((await put("clean.txt", "# Clean\n\nTake the train.")).statusCode).toBe(202);
    await ctx.services.intake.idle();
    expect((await status("clean.txt"))!.status).toBe("pending");
    expect(clamd.state.scanned).toBe(scanned + 2);
    expect(await readdir(intakeDir()).catch(() => [])).toEqual([]);
  });
});
