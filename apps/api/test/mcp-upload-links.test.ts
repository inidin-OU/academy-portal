import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import type { AuthResponse } from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  OPERATOR_PASSWORD,
  platformAccountSession,
  signup,
  type TestContext,
} from "./helpers.js";
import { exclusionOf, routeKey } from "../src/modules/mcp/coverage.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

async function tokenFor(session: AuthResponse, extra: object = {}) {
  const make = (more: object) =>
    ctx.app.inject({
      method: "POST",
      url: "/v1/me/tokens",
      headers: bearer(session.token),
      payload: { name: "Claude Code", ...extra, ...more },
    });
  let res = await make({});
  if (res.json().error === "wrong_password") res = await make({ password: OPERATOR_PASSWORD });
  expect(res.statusCode).toBe(201);
  return res.json() as { secret: string; token: { id: string } };
}

let rpcId = 0;
async function rpc(secret: string, method: string, params?: object) {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/mcp",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    payload: { jsonrpc: "2.0", id: ++rpcId, method, ...(params ? { params } : {}) },
  });
  expect(res.statusCode).toBe(200);
  return res.json();
}
type Result = {
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};
const call = async (secret: string, name: string, args: object = {}) =>
  (await rpc(secret, "tools/call", { name, arguments: args })).result as Result;
const toolNames = async (secret: string) =>
  ((await rpc(secret, "tools/list")).result.tools as { name: string }[]).map((t) => t.name);

interface Link {
  linkId: string;
  url: string;
  method: string;
  headers: Record<string, string>;
  expiresAt: string;
  curl: string;
}

/** A file larger than an assistant can send as Base64 (about 4 MB). */
const BIG = randomBytes(5 * 1024 * 1024);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

async function trainerWithDiagram() {
  const owner = await signup(ctx.app);
  const trainer = await addUser(ctx.app, owner, "trainer");
  const token = await tokenFor(trainer);
  const made = await call(token.secret, "create_diagram", { title: "Mit großer Datei", type: "mindmap" });
  expect(made.isError).toBeUndefined();
  return { owner, trainer, token, diagramId: (made.structuredContent!.diagram as { id: string }).id };
}

async function linkFor(secret: string, diagramId: string, file: Buffer = BIG, more: object = {}) {
  const res = await call(secret, "create_upload_link", {
    tool: "upload_diagram_file",
    arguments: { id: diagramId, fileName: "Aufzeichnung März.bin" },
    size: file.length,
    sha256: sha(file),
    ...more,
  });
  expect(res.isError, res.content[0]!.text).toBeUndefined();
  return res.structuredContent as unknown as Link;
}

/** What the curl command does: PUT the bytes with the link's key. */
const upload = (link: Link, payload: Buffer, key = link.headers.authorization!) =>
  ctx.app.inject({
    method: "PUT",
    url: new URL(link.url).pathname,
    headers: { authorization: key, "content-type": "application/octet-stream" },
    payload,
  });

describe("upload links for large files (ADR 0504)", () => {
  it("take a file over 4 MB once, run the file tool as the person, and hand its answer to finish_upload", async () => {
    const { token, diagramId } = await trainerWithDiagram();
    expect(await toolNames(token.secret)).toEqual(expect.arrayContaining(["create_upload_link", "finish_upload"]));

    const link = await linkFor(token.secret, diagramId, BIG, { path: "/home/me/Aufnahme.bin" });
    expect(link.method).toBe("PUT");
    expect(link.url).toMatch(new RegExp(`/v1/mcp/uploads/${link.linkId}$`));
    expect(link.headers.authorization).toMatch(/^Bearer upl_[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(link.expiresAt) - Date.now()).toBeGreaterThan(14 * 60_000);
    expect(Date.parse(link.expiresAt) - Date.now()).toBeLessThanOrEqual(15 * 60_000);
    expect(link.curl).toContain(`-T "/home/me/Aufnahme.bin"`);
    expect(link.curl).toContain(link.headers.authorization);
    // Only the key's hash is kept.
    const [row] = await ctx.services.sql<
      { keyHash: string }[]
    >`select key_hash from mcp_upload_links where id = ${link.linkId}`;
    expect(row!.keyHash).toBe(sha(Buffer.from(link.headers.authorization!.slice("Bearer ".length))));

    const early = await call(token.secret, "finish_upload", { linkId: link.linkId });
    expect(early.isError).toBe(true);
    expect(early.content[0]!.text).toContain("Nothing was uploaded yet");

    // No key, a wrong key: refused, and the link stays usable.
    expect((await upload(link, BIG, "")).statusCode).toBe(401);
    expect((await upload(link, BIG, `Bearer upl_${randomBytes(32).toString("base64url")}`)).statusCode).toBe(404);

    const sent = await upload(link, BIG);
    expect(sent.statusCode, sent.body).toBeLessThan(300);
    expect(sent.json().file).toMatchObject({ filename: "Aufzeichnung März.bin", sizeBytes: BIG.length });

    const done = await call(token.secret, "finish_upload", { linkId: link.linkId });
    expect(done.isError).toBeUndefined();
    expect((done.structuredContent!.file as { sizeBytes: number }).sizeBytes).toBe(BIG.length);
    // Closed: neither the upload nor finish works again.
    expect((await upload(link, BIG)).json()).toMatchObject({ error: "upload_link_invalid" });
    expect((await call(token.secret, "finish_upload", { linkId: link.linkId })).isError).toBe(true);
    expect((await ctx.services.sql`select 1 from mcp_upload_links where id = ${link.linkId}`).length).toBe(0);

    // The upload route has no tool of its own: its credential is the link.
    expect(exclusionOf(routeKey("PUT", "/v1/mcp/uploads/{id}"))?.reason).toContain("one-time key");
  });

  it("refuse a file other than the announced one, and are spent by the attempt", async () => {
    const { token, diagramId } = await trainerWithDiagram();
    const small = randomBytes(64 * 1024);

    // Same size, other bytes: the SHA-256 differs.
    const a = await linkFor(token.secret, diagramId, small);
    const other = await upload(a, randomBytes(small.length));
    expect(other.statusCode).toBe(400);
    expect(other.json().error).toBe("upload_mismatch");
    const finished = await call(token.secret, "finish_upload", { linkId: a.linkId });
    expect(finished.isError).toBe(true);
    expect(finished.content[0]!.text).toContain("upload_mismatch");
    expect((await upload(a, small)).statusCode).toBe(404);

    // Longer and shorter than announced.
    const b = await linkFor(token.secret, diagramId, small);
    expect((await upload(b, Buffer.concat([small, Buffer.from("x")]))).json().error).toBe("upload_mismatch");
    const c = await linkFor(token.secret, diagramId, small);
    expect((await upload(c, small.subarray(1))).json().error).toBe("upload_mismatch");
  });

  it("expire after 15 minutes unused", async () => {
    const { token, diagramId } = await trainerWithDiagram();
    const link = await linkFor(token.secret, diagramId);
    await ctx.services
      .sql`update mcp_upload_links set expires_at = now() - interval '1 second' where id = ${link.linkId}`;
    expect((await upload(link, BIG)).json()).toMatchObject({ error: "upload_link_invalid" });
    const finished = await call(token.secret, "finish_upload", { linkId: link.linkId });
    expect(finished.isError).toBe(true);
    expect(finished.content[0]!.text).toContain("expired");
  });

  it("stop working when the token is revoked or the person loses the right", async () => {
    const { trainer, token, diagramId } = await trainerWithDiagram();
    const link = await linkFor(token.secret, diagramId);
    const revoked = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/me/tokens/${token.token.id}`,
      headers: bearer(trainer.token),
    });
    expect(revoked.statusCode).toBe(200);
    const res = await upload(link, BIG);
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe("token_revoked");

    const again = await trainerWithDiagram();
    const second = await linkFor(again.token.secret, again.diagramId);
    await ctx.services.sql`update users set roles = '{student}' where id = ${again.trainer.user.id}`;
    const refused = await upload(second, BIG);
    expect(refused.statusCode).toBe(403);
  });

  it("are not made for read-only tokens, other tools, or tools the person may not use", async () => {
    const { owner, trainer, diagramId } = await trainerWithDiagram();
    const readOnly = await tokenFor(trainer, { readOnly: true });
    expect(await toolNames(readOnly.secret)).not.toContain("create_upload_link");
    const ro = await call(readOnly.secret, "create_upload_link", {
      tool: "upload_diagram_file",
      arguments: { id: diagramId, fileName: "a.bin" },
      size: 10,
      sha256: sha(Buffer.alloc(10)),
    });
    expect(ro.isError).toBe(true);
    expect(ro.content[0]!.text).toContain("only read");

    const writer = await tokenFor(trainer);
    const notAFileTool = await call(writer.secret, "create_upload_link", {
      tool: "create_diagram",
      arguments: { title: "x", type: "mindmap" },
      size: 10,
      sha256: sha(Buffer.alloc(10)),
    });
    expect(notAFileTool.isError).toBe(true);
    expect(notAFileTool.content[0]!.text).toContain("no file tool");
    // The tool's own arguments are checked when the link is made.
    const badArgs = await call(writer.secret, "create_upload_link", {
      tool: "upload_diagram_file",
      arguments: { id: "not-an-id" },
      size: 10,
      sha256: sha(Buffer.alloc(10)),
    });
    expect(badArgs.isError).toBe(true);

    const student = await tokenFor(await addUser(ctx.app, owner, "student"));
    const forbidden = await call(student.secret, "create_upload_link", {
      tool: "upload_diagram_file",
      arguments: { id: diagramId, fileName: "a.bin" },
      size: 10,
      sha256: sha(Buffer.alloc(10)),
    });
    expect(forbidden.isError).toBe(true);
  });

  it("belong to their person and organisation", async () => {
    const a = await trainerWithDiagram();
    const b = await trainerWithDiagram();
    const link = await linkFor(a.token.secret, a.diagramId);
    // Someone else can't read or close it.
    const foreign = await call(b.token.secret, "finish_upload", { linkId: link.linkId });
    expect(foreign.isError).toBe(true);
    expect(foreign.content[0]!.text).toContain("No upload link of yours");
    // A's key opens no other link.
    const bLink = await linkFor(b.token.secret, b.diagramId);
    expect((await upload(bLink, BIG, link.headers.authorization)).statusCode).toBe(404);
    // A link for another organisation's diagram runs into the route's own check.
    const cross = await linkFor(b.token.secret, a.diagramId);
    const res = await upload(cross, BIG);
    expect(res.statusCode).toBe(404);
    const finished = await call(b.token.secret, "finish_upload", { linkId: cross.linkId });
    expect(finished.isError).toBe(true);
    expect((await ctx.services.sql`select 1 from diagram_files where diagram_id = ${a.diagramId}`).length).toBe(0);
  });

  it("are limited to a few open at once", async () => {
    const { token, diagramId } = await trainerWithDiagram();
    for (let i = 0; i < 5; i++) await linkFor(token.secret, diagramId);
    const sixth = await call(token.secret, "create_upload_link", {
      tool: "upload_diagram_file",
      arguments: { id: diagramId, fileName: "a.bin" },
      size: BIG.length,
      sha256: sha(BIG),
    });
    expect(sixth.isError).toBe(true);
    expect(sixth.content[0]!.text).toContain("too_many_upload_links");
  });

  it("go with the person's tokens when the person is erased", async () => {
    const { owner, trainer, token, diagramId } = await trainerWithDiagram();
    const link = await linkFor(token.secret, diagramId);
    const erased = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/admin/users/${trainer.user.id}`,
      headers: bearer(owner.token),
    });
    expect(erased.statusCode).toBeLessThan(300);
    expect((await ctx.services.sql`select 1 from mcp_upload_links where id = ${link.linkId}`).length).toBe(0);
    expect((await upload(link, BIG)).statusCode).toBe(404);
  });

  it("leave an audit trail: the organisation's log, or the platform's for a platform account", async () => {
    const entries = (table: "audit_log" | "platform_audit_log", linkId: string) =>
      table === "audit_log"
        ? ctx.services.sql<{ action: string; actorId: string }[]>`
            select action, actor_id from audit_log where target = ${`mcp-upload-links/${linkId}`} order by seq`
        : ctx.services.sql<{ action: string; actorId: string }[]>`
            select action, actor_id from platform_audit_log where target = ${`mcp-upload-links/${linkId}`} order by seq`;

    const { trainer, token, diagramId } = await trainerWithDiagram();
    const orgLink = await linkFor(token.secret, diagramId);
    expect((await upload(orgLink, BIG)).statusCode).toBeLessThan(300);
    expect(await entries("audit_log", orgLink.linkId)).toEqual([
      { action: "mcp.upload_link.created", actorId: trainer.user.id },
      { action: "mcp.upload_link.used", actorId: trainer.user.id },
    ]);
    expect(await entries("platform_audit_log", orgLink.linkId)).toEqual([]);

    // A free learner has no organisation: the platform's own log keeps the entries.
    const learner = await platformAccountSession(ctx);
    const [account] = await ctx.services.sql<{ id: string }[]>`
      select id from accounts where email = ${learner.user.email} and tenant_id is null`;
    await ctx.services.sql`insert into platform_plans (account_id) values (${account!.id})`;
    const learnerToken = await tokenFor(learner, { password: "Learning pass phrase 7!" });
    const notes = Buffer.from("# Photosynthese\n\nPflanzen wandeln Licht in chemische Energie um.\n");
    const made = await call(learnerToken.secret, "create_upload_link", {
      tool: "upload_pro_document",
      arguments: { fileName: "Biologie.md" },
      size: notes.length,
      sha256: sha(notes),
    });
    expect(made.isError, made.content[0]!.text).toBeUndefined();
    const accountLink = made.structuredContent as unknown as Link;
    const sent = await upload(accountLink, notes);
    expect(sent.statusCode, sent.body).toBeLessThan(300);
    const done = await call(learnerToken.secret, "finish_upload", { linkId: accountLink.linkId });
    expect(done.isError, done.content[0]!.text).toBeUndefined();
    expect(await entries("platform_audit_log", accountLink.linkId)).toEqual([
      { action: "mcp.upload_link.created", actorId: account!.id },
      { action: "mcp.upload_link.used", actorId: account!.id },
    ]);
    expect(await entries("audit_log", accountLink.linkId)).toEqual([]);
  });
});
