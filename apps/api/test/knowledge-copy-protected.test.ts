import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { hashConnectorToken } from "../src/knowledge/connectors.js";
import { DEFAULT_FILE_LIMITS, checkFile } from "../src/knowledge/file-check.js";
import { checkFileAt } from "../src/knowledge/file-check-path.js";
import { pdfSecurity } from "../src/knowledge/pdf-security.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * Encrypted PDFs that may only restrict copying (ADR 0534): nothing is decrypted (the owner's
 * decision). A PDF of the standard security handler is "copy-protected": what is readable of it is
 * checked, and it is read once the organisation confirmed its rights to it, with the upload or by an
 * administrator; the reader then opens it, or refuses it when it needs a password. The samples were
 * made by real tools (fixtures/pdf-security/make.py: pypdf, RC4 40 and 128 bit; gs-r3.pdf by
 * Ghostscript 10.04, with object streams).
 */

const FIXTURES = join(import.meta.dirname, "fixtures", "pdf-security");
const sample = (name: string) => readFileSync(join(FIXTURES, name));
/** A copy-protected sample with a script in a plain, unencrypted dictionary. */
const withPlainScript = () =>
  Buffer.from(
    sample("r3.pdf")
      .toString("latin1")
      .replace("/Type /Catalog", "/Type /Catalog /OpenAction << /S /JavaScript /JS (x) >>"),
    "latin1",
  );

let ctx: TestContext;
let docling: Server;
let dir: string;
/** The reads the stand-in got, and what it answers next: the text, or the refusal of a password. */
const asked: string[] = [];
let answer: "text" | "password" = "text";

function fakeDocling(): Promise<string> {
  docling = createServer((req, res) => {
    const json = (body: unknown) =>
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.method === "POST" && req.url === "/v1/convert/file/async") {
      req.resume();
      req.on("end", () => {
        asked.push("read");
        json({ task_id: "t1", task_status: "pending" });
      });
      return;
    }
    if (req.url === "/v1/status/poll/t1") return json({ task_id: "t1", task_status: "success" });
    if (req.url === "/v1/result/t1")
      return json(
        answer === "password"
          ? {
              status: "failure",
              document: null,
              errors: [{ module_name: "pdf_backend", error_message: "Incorrect password" }],
            }
          : { status: "success", document: { md_content: "# Prüfbericht\n\nHallo Kopierschutz." }, errors: [] },
      );
    res.writeHead(404).end();
  });
  return new Promise((resolve) =>
    docling.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(docling.address() as AddressInfo).port}`)),
  );
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "copy-protected-"));
  const base = loadConfig();
  ctx = await createTestApp({ knowledge: { ...base.knowledge, doclingUrl: await fakeDocling() } });
});
afterAll(async () => {
  await ctx.close();
  docling.close();
  await rm(dir, { recursive: true, force: true });
});

describe("how an encrypted PDF is protected, read without decrypting", () => {
  it("names the standard security handler and its revision, and any other as needing a password", () => {
    expect(pdfSecurity(sample("plain.pdf").toString("latin1"))).toBeNull();
    for (const [name, revision] of [
      ["r2.pdf", 2],
      ["r3.pdf", 3],
      ["gs-r3.pdf", 3],
      // A password to open it can't be told without decrypting: the reader tells, after the confirmation.
      ["password-r3.pdf", 3],
    ] as const) {
      expect(pdfSecurity(sample(name).toString("latin1")), name).toEqual({ kind: "standard", revision });
    }
    // An /Encrypt that can't be found or understood, or another handler (certificates), needs more than the file.
    expect(pdfSecurity("%PDF-1.7\ntrailer\n<< /Encrypt 9 0 R >>\n%%EOF")).toEqual({ kind: "password" });
    expect(
      pdfSecurity("%PDF-1.7\n9 0 obj\n<< /Filter /Adobe.PubSec /V 4 >>\nendobj\ntrailer\n<< /Encrypt 9 0 R >>\n%%EOF"),
    ).toEqual({ kind: "password" });
  });
});

describe("the byte check of a copy-protected PDF", () => {
  it("names it copy-protected, checks what is readable, and can't see into encrypted streams", async () => {
    const limits = DEFAULT_FILE_LIMITS;
    expect(checkFile(sample("plain.pdf"), "pdf", limits)).toBeNull();
    for (const name of ["r2.pdf", "r3.pdf", "password-r3.pdf"])
      expect(checkFile(sample(name), "pdf", limits), name).toBe("copy_protected");
    // Ghostscript's encrypted object streams can't be read: no refusal for that, it is what is confirmed.
    expect(checkFile(sample("gs-r3.pdf"), "pdf", limits)).toBe("copy_protected");
    // A script in a plain dictionary is found; one only inside an encrypted stream can't be (the confirmation covers it).
    expect(checkFile(withPlainScript(), "pdf", limits)).toBe("active_content");
    expect(checkFile(sample("js-r3.pdf"), "pdf", limits)).toBe("copy_protected");
    // An unencrypted PDF with an object stream that can't be read is still refused.
    const broken =
      "%PDF-1.7\n1 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Length 5 /Filter /FlateDecode >>\nstream\nxxxxx\nendstream\nendobj\n%%EOF";
    expect(checkFile(Buffer.from(broken, "latin1"), "pdf", limits)).toBe("active_content");
    const file = join(dir, "r3.pdf");
    await writeFile(file, sample("r3.pdf"));
    expect(await checkFileAt(file, "pdf", limits)).toBe("copy_protected");
  });
});

const call = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(token),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });

async function organisation() {
  const owner = await signup(ctx.app);
  await ctx.services.sql`update tenants set knowledge_sources = true where id = ${owner.user.tenantId}`;
  const area = (await call(owner.token, "POST", "/v1/admin/knowledge/upload-areas", { name: "Prüfberichte" })).json()
    .area as { id: string };
  return { owner, area };
}

const documentRow = async (id: string) =>
  (
    await ctx.services.sql<
      { status: string; statusReason: string | null; copyProtected: boolean; confirmedBy: string | null }[]
    >`select status, status_reason, copy_protected, copy_protected_confirmed_by as confirmed_by from knowledge_documents where id = ${id}`
  )[0]!;

const confirmations = async (tenantId: string) =>
  ctx.services.sql<{ details: { via: string } }[]>`
    select details from audit_log where tenant_id = ${tenantId} and action = 'knowledge.copy_protected_confirmed'
  `;

/** A file announced and sent as an upload, with the rights confirmed or not. */
async function uploadFile(token: string, areaId: string, path: string, file: Buffer, copyProtected = false) {
  const started = await call(token, "POST", "/v1/knowledge/uploads", {
    areaId,
    path,
    size: file.length,
    copyProtected,
  });
  const id = started.json().upload.id as string;
  const sent = await ctx.app.inject({
    method: "PUT",
    url: `/v1/knowledge/uploads/${id}/content`,
    headers: { ...bearer(token), "content-type": "application/octet-stream" },
    payload: file,
  });
  await ctx.services.intake.idle();
  return { id, sent };
}

describe("an upload of a copy-protected PDF", () => {
  it("is refused until the uploader confirms the rights, then read and marked", async () => {
    const { owner, area } = await organisation();
    answer = "text";
    asked.length = 0;
    const first = await uploadFile(owner.token, area.id, "pruefbericht.pdf", sample("r3.pdf"));
    expect(first.sent.statusCode).toBe(409);
    expect(first.sent.json().error).toBe("copy_protected");
    expect(await documentRow(first.id)).toMatchObject({ status: "skipped", statusReason: "copy_protected" });
    expect(asked).toEqual([]);

    // Sent again with the confirmation: read, marked, the confirmation on record.
    const again = await uploadFile(owner.token, area.id, "pruefbericht.pdf", sample("r3.pdf"), true);
    expect(again.id).toBe(first.id);
    expect(again.sent.statusCode).toBe(202);
    expect(asked).toEqual(["read"]);
    expect(await documentRow(again.id)).toMatchObject({ copyProtected: true, confirmedBy: owner.user.id });
    expect((await documentRow(again.id)).status).not.toBe("skipped");
    expect((await confirmations(owner.user.tenantId)).map((c) => c.details.via)).toEqual(["upload"]);
    const view = (await call(owner.token, "GET", `/v1/admin/knowledge/documents/${again.id}`)).json().document;
    expect(view).toMatchObject({ copyProtected: true, copyProtectedConfirmed: true, uploaded: true });
    // An administrator can't confirm an upload in its place: the file is gone, it is sent again.
    await ctx.services
      .sql`update knowledge_documents set status = 'skipped', status_reason = 'copy_protected' where id = ${again.id}`;
    const byAdmin = await call(owner.token, "POST", `/v1/admin/knowledge/documents/${again.id}/copy-protected`);
    expect(byAdmin.json().error).toBe("upload_send_again");
  });

  it("stays out when the reader needs a password to open it, and when a readable part runs something", async () => {
    const { owner, area } = await organisation();
    answer = "password";
    const locked = await uploadFile(owner.token, area.id, "gesperrt.pdf", sample("password-r3.pdf"), true);
    expect(locked.sent.statusCode).toBe(202);
    expect(await documentRow(locked.id)).toMatchObject({ statusReason: "encrypted", copyProtected: false });
    answer = "text";
    const script = await uploadFile(owner.token, area.id, "skript.pdf", withPlainScript(), true);
    expect(script.sent.json().error).toBe("file_type_unsupported");
    expect((await documentRow(script.id)).statusReason).toBe("active_content");
  });
});

describe("a connector's copy-protected PDF", () => {
  it("waits for an administrator, who confirms the rights; it is then asked for again and read", async () => {
    const { owner } = await organisation();
    const tenantId = owner.user.tenantId;
    const token = `ck_${randomBytes(16).toString("hex")}`;
    const [connector] = await ctx.services.sql<{ id: string }[]>`
      insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
      values (${tenantId}, 'Share', 'customer', 'academy.fileshare', ${hashConnectorToken(token)}, ${token.slice(0, 7)}) returning id
    `;
    const [source] = await ctx.services.sql<{ id: string }[]>`
      insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${connector!.id}, 'Share', '{}') returning id
    `;
    const externalId = randomUUID();
    await ctx.app.inject({
      method: "POST",
      url: `/v1/connector/sources/${source!.id}/documents`,
      headers: { authorization: `Bearer ${token}` },
      payload: { documents: [{ externalId, path: "/Pruefbericht.pdf", title: "Pruefbericht.pdf", etag: "1" }] },
    });
    const [doc] = await ctx.services.sql<
      { id: string }[]
    >`select id from knowledge_documents where source_id = ${source!.id}`;
    const content = () =>
      ctx.app.inject({
        method: "PUT",
        url: `/v1/connector/sources/${source!.id}/documents/${externalId}/content`,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream" },
        payload: sample("gs-r3.pdf"),
      });
    expect((await content()).json().error).toBe("copy_protected");
    expect(await documentRow(doc!.id)).toMatchObject({ status: "skipped", statusReason: "copy_protected" });

    // Only an administrator confirms, and only a document refused as copy-protected.
    const trainer = await addUser(ctx.app, owner, "trainer");
    const url = `/v1/admin/knowledge/documents/${doc!.id}/copy-protected`;
    expect((await call(trainer.token, "POST", url)).statusCode).toBe(403);
    expect((await call(owner.token, "POST", url)).json()).toEqual({ status: "awaiting_content" });
    expect((await confirmations(tenantId)).map((c) => c.details.via)).toEqual(["document"]);
    expect((await call(owner.token, "POST", url)).json().error).toBe("not_copy_protected");

    // The connector sends it again: read now, and marked.
    answer = "text";
    asked.length = 0;
    expect((await content()).statusCode).toBeLessThan(300);
    await ctx.services.intake.idle();
    expect(asked).toEqual(["read"]);
    expect(await documentRow(doc!.id)).toMatchObject({ copyProtected: true, confirmedBy: owner.user.id });
  });
});
