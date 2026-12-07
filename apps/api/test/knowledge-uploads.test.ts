import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { intakeDir } from "../src/knowledge/intake.js";
import { expireUploads, noticeHeldUploads } from "../src/knowledge/uploads.js";
import { orgPassages } from "../src/commons/org-courses.js";
import { createTopic } from "../src/kits/store.js";
import { CreateKitTopicRequest } from "@academy/contracts";
import type { Claims } from "../src/auth/plugin.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { EICAR, fakeClamd } from "./file-fixtures.js";

/** Uploaded files in an organisation's knowledge (ADR 0400): areas, the rights question, quarantine, deadlines. */

let ctx: TestContext;
let mailer: MemoryMailer;
const clamd = fakeClamd();

beforeAll(async () => {
  const base = loadConfig();
  ctx = await createTestApp({ knowledge: { ...base.knowledge, clamdSocket: await clamd.start() } });
  mailer = ctx.services.mailer as MemoryMailer;
});
afterAll(async () => {
  await ctx.close();
  clamd.stop();
});

const call = (token: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(token),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
const bytes = (token: string, id: string, body: string | Buffer) =>
  ctx.app.inject({
    method: "PUT",
    url: `/v1/knowledge/uploads/${id}/content`,
    headers: { ...bearer(token), "content-type": "application/octet-stream" },
    payload: Buffer.from(body),
  });

const DECLARED = "We confirm that this material belongs to us.";

async function organisation() {
  const owner = await signup(ctx.app);
  await ctx.services.sql`update tenants set knowledge_sources = true where id = ${owner.user.tenantId}`;
  const area = (await call(owner.token, "POST", "/v1/admin/knowledge/upload-areas", { name: "Processes" })).json()
    .area as { id: string };
  return { owner, area };
}

/** Announces a file and sends it; the upload as it stands once read. */
async function upload(
  token: string,
  body: Record<string, unknown>,
  content: string | Buffer = "# Travel policy\n\nTravel by train where you can.",
) {
  const started = await call(token, "POST", "/v1/knowledge/uploads", { size: Buffer.byteLength(content), ...body });
  expect(started.statusCode, started.body).toBe(201);
  const id = started.json().upload.id as string;
  const sent = await bytes(token, id, content);
  await ctx.services.intake.idle();
  return { id, sent };
}

const doc = async (id: string) =>
  (
    await ctx.services.sql<
      {
        status: string;
        statusReason: string | null;
        held: boolean;
        origin: string | null;
        expiresAt: Date | null;
        etag: string;
      }[]
    >`
    select status, status_reason, held, origin, expires_at, etag from knowledge_documents where id = ${id}
  `
  )[0];

describe("upload areas", () => {
  it("are kept by administrators, listed for trainers, apart from the connectors' sources; learners see nothing", async () => {
    const { owner, area } = await organisation();
    const trainer = await addUser(ctx.app, owner, "trainer");
    const student = await addUser(ctx.app, owner, "student");
    expect(
      (await call(trainer.token, "GET", "/v1/knowledge/upload-areas")).json().areas.map((a: { id: string }) => a.id),
    ).toEqual([area.id]);
    expect((await call(trainer.token, "POST", "/v1/admin/knowledge/upload-areas", { name: "Mine" })).statusCode).toBe(
      403,
    );
    expect((await call(student.token, "GET", "/v1/knowledge/upload-areas")).statusCode).toBe(403);
    expect(
      (await call(student.token, "POST", "/v1/knowledge/uploads", { areaId: area.id, path: "a.md", size: 1 }))
        .statusCode,
    ).toBe(403);
    // Not a source with a connector to sync, nor a connector to set up.
    expect((await call(owner.token, "GET", "/v1/admin/knowledge/sources")).json().sources).toEqual([]);
    expect((await call(owner.token, "GET", "/v1/admin/knowledge/connectors")).json().connectors).toEqual([]);
    // Another organisation's area isn't there.
    const other = await organisation();
    expect(
      (await call(owner.token, "POST", "/v1/knowledge/uploads", { areaId: other.area.id, path: "a.md", size: 1 }))
        .statusCode,
    ).toBe(404);
  });
});

describe("uploading", () => {
  it("reads an administrator's file, deletes it, and keeps its text as declared", async () => {
    const { owner, area } = await organisation();
    const { id, sent } = await upload(owner.token, {
      areaId: area.id,
      path: "Policies/2026/travel.md",
      origin: "own",
      confirmed: true,
      declaration: DECLARED,
    });
    expect(sent.statusCode).toBe(202);
    expect(await doc(id)).toMatchObject({ status: "pending", held: false, origin: "own", expiresAt: null });
    expect((await doc(id))!.etag).toMatch(/^[0-9a-f]{64}$/);
    expect((await readdir(intakeDir()).catch(() => [])).length).toBe(0);
    const [log] = await ctx.services.sql<{ details: Record<string, unknown> }[]>`
      select details from audit_log where tenant_id = ${owner.user.tenantId} and action = 'knowledge.upload_declared' and target = ${`knowledge_document:${id}`}
    `;
    expect(log!.details).toMatchObject({
      origin: "own",
      declaration: DECLARED,
      path: "Policies/2026/travel.md",
      held: false,
    });
    // The same path again is a new version of it, waiting for its bytes.
    const again = await call(owner.token, "POST", "/v1/knowledge/uploads", {
      areaId: area.id,
      path: "Policies/2026/travel.md",
      size: 10,
      origin: "own",
      confirmed: true,
      declaration: DECLARED,
    });
    expect(again.json().upload.id).toBe(id);
    expect((await doc(id))!.status).toBe("awaiting_content");
  });

  it("asks the confirmation for keeping, the proof for a licence, and keeps analysis-only text 90 days at most", async () => {
    const { owner, area } = await organisation();
    const at = { areaId: area.id, size: 10 };
    expect(
      (await call(owner.token, "POST", "/v1/knowledge/uploads", { ...at, path: "a.md", origin: "own" })).statusCode,
    ).toBe(400);
    expect(
      (
        await call(owner.token, "POST", "/v1/knowledge/uploads", {
          ...at,
          path: "a.md",
          origin: "licensed_permanent",
          confirmed: true,
          declaration: DECLARED,
        })
      ).statusCode,
    ).toBe(400);
    expect((await call(owner.token, "POST", "/v1/knowledge/uploads", { ...at, path: "../a.md" })).statusCode).toBe(400);
    expect((await call(owner.token, "POST", "/v1/knowledge/uploads", { ...at, path: "tool.exe" })).json().error).toBe(
      "file_type_unsupported",
    );
    expect(
      (
        await call(owner.token, "POST", "/v1/knowledge/uploads", {
          ...at,
          path: "a.md",
          batch: { files: 100_000, bytes: 10 },
        })
      ).json().error,
    ).toBe("batch_too_large");
    const licensed = await call(owner.token, "POST", "/v1/knowledge/uploads", {
      ...at,
      path: "norm.md",
      origin: "licensed_permanent",
      confirmed: true,
      declaration: DECLARED,
      licenceProof: "Contract 42 of 01.02.2026",
    });
    expect(licensed.json().upload).toMatchObject({
      origin: "licensed_permanent",
      licenceProof: "Contract 42 of 01.02.2026",
      expiresAt: null,
    });
    // The default: for analysis only, its text deleted after 90 days at the latest.
    const { id } = await upload(owner.token, { areaId: area.id, path: "book.md" });
    const d = await doc(id);
    expect(d!.origin).toBe("licensed_analysis");
    const days = (d!.expiresAt!.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(89);
    expect(days).toBeLessThanOrEqual(90);
  });

  it("refuses files whose bytes aren't what they say, and deletes malware unread", async () => {
    const { owner, area } = await organisation();
    const renamed = await upload(
      owner.token,
      { areaId: area.id, path: "notes.md" },
      Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00]),
    );
    expect(renamed.sent.statusCode).toBe(415);
    expect(await doc(renamed.id)).toMatchObject({ status: "skipped", statusReason: "file_type_mismatch" });
    const infected = await upload(owner.token, { areaId: area.id, path: "notes.txt" }, EICAR);
    expect(await doc(infected.id)).toMatchObject({ status: "failed", statusReason: "malware_found" });
    // Its bytes come once: another try is a new upload.
    expect((await bytes(owner.token, infected.id, "again")).statusCode).toBe(409);
  });

  it("is a person's step: an access token can't upload", async () => {
    const { owner, area } = await organisation();
    const { iat: _i, exp: _e, ...claims } = ctx.app.jwt.decode(owner.token) as Record<string, unknown>;
    const token = ctx.app.jwt.sign({ ...(claims as never as Claims), scp: ["learn:write"] });
    expect(
      (await call(token, "POST", "/v1/knowledge/uploads", { areaId: area.id, path: "a.md", size: 1 })).statusCode,
    ).toBe(403);
  });
});

describe("a trainer's upload", () => {
  it("waits for an administrator unread by the AI; approved it is analysed, rejected it is gone; the trainer is told", async () => {
    const { owner, area } = await organisation();
    const trainer = await addUser(ctx.app, owner, "trainer");
    const first = await upload(trainer.token, {
      areaId: area.id,
      path: "security.md",
      origin: "own",
      confirmed: true,
      declaration: DECLARED,
    });
    expect(await doc(first.id)).toMatchObject({ status: "quarantined", held: true });
    const waitDays = ((await doc(first.id))!.expiresAt!.getTime() - Date.now()) / 86_400_000;
    expect(waitDays).toBeGreaterThan(29);
    // Not in the organisation's search while it waits.
    const found = await ctx.services.sql`select 1 from knowledge_documents where id = ${first.id} and status = 'ready'`;
    expect(found.length).toBe(0);
    // The trainer sees their own; an administrator sees the text read from it.
    expect(
      (await call(trainer.token, "GET", "/v1/knowledge/uploads")).json().uploads.map((u: { id: string }) => u.id),
    ).toEqual([first.id]);
    expect((await call(trainer.token, "GET", `/v1/admin/knowledge/uploads/${first.id}/held`)).statusCode).toBe(403);
    const held = (await call(owner.token, "GET", `/v1/admin/knowledge/uploads/${first.id}/held`)).json().upload;
    expect(held.passages[0].text).toContain("Travel by train");
    expect(held.declaration).toBe(DECLARED);

    // Administrators hear once a day that uploads wait.
    await noticeHeldUploads({ sql: ctx.services.sql, mailer, webUrl: "https://academy.test", log: console });
    expect(
      mailer.sent.some(
        (m) => m.to === owner.user.email.toLowerCase() && m.subject === "Uploads wait for your decision",
      ),
    ).toBe(true);
    const sentBefore = mailer.sent.length;
    await noticeHeldUploads({ sql: ctx.services.sql, mailer, webUrl: "https://academy.test", log: console });
    expect(mailer.sent.length).toBe(sentBefore);

    const approved = await call(owner.token, "POST", `/v1/admin/knowledge/uploads/${first.id}/decision`, {
      decision: "approve",
    });
    expect(approved.statusCode).toBe(200);
    expect(await doc(first.id)).toMatchObject({ status: "pending", held: false, expiresAt: null });
    expect(mailer.sent.at(-1)).toMatchObject({
      to: trainer.user.email.toLowerCase(),
      subject: "Your upload “security.md” was approved",
    });
    // Approved, it is the organisation's: the trainer doesn't delete it.
    expect((await call(trainer.token, "DELETE", `/v1/knowledge/uploads/${first.id}`)).json().error).toBe(
      "upload_approved",
    );

    const second = await upload(trainer.token, { areaId: area.id, path: "draft.md" });
    expect(
      (
        await call(owner.token, "POST", `/v1/admin/knowledge/uploads/${second.id}/decision`, {
          decision: "reject",
          note: "not ours",
        })
      ).statusCode,
    ).toBe(200);
    expect(await doc(second.id)).toBeUndefined();
    expect(mailer.sent.at(-1)).toMatchObject({
      to: trainer.user.email.toLowerCase(),
      subject: "Your upload “draft.md” was not approved",
    });
  });

  it("can't replace what someone else uploaded, and is deleted when nobody decides in time", async () => {
    const { owner, area } = await organisation();
    const trainer = await addUser(ctx.app, owner, "trainer");
    await upload(owner.token, {
      areaId: area.id,
      path: "policy.md",
      origin: "own",
      confirmed: true,
      declaration: DECLARED,
    });
    expect(
      (
        await call(trainer.token, "POST", "/v1/knowledge/uploads", { areaId: area.id, path: "policy.md", size: 5 })
      ).json().error,
    ).toBe("upload_exists");

    const late = await upload(trainer.token, { areaId: area.id, path: "late.md" });
    await ctx.services
      .sql`update knowledge_documents set expires_at = now() - interval '1 minute' where id = ${late.id}`;
    await expireUploads({ sql: ctx.services.sql, mailer, webUrl: "https://academy.test", log: console });
    expect(await doc(late.id)).toBeUndefined();
    expect(mailer.sent.at(-1)).toMatchObject({
      to: trainer.user.email.toLowerCase(),
      subject: "Your upload “late.md” was deleted",
    });
  });
});

describe("knowledge for topics of the course factory (ADR 0402)", () => {
  it("is read only by the topics it is given to; a public topic reads nothing else", async () => {
    const { owner, area: open } = await organisation();
    // The organisation's topics, as its trainers make them.
    const topic = (body: object) =>
      createTopic(ctx.services.sql, CreateKitTopicRequest.parse(body), null, owner.user.tenantId);
    const internal = await topic({ key: "release-internal", title: "Releases intern" });
    const other = await topic({ key: "other-internal", title: "Anderes" });
    const publicTopic = await topic({ key: "release-public", title: "Releases für Kunden", workPath: "org_public" });
    const made = await call(owner.token, "POST", "/v1/admin/knowledge/upload-areas", {
      name: "Releases",
      kitTopicIds: [internal, publicTopic],
    });
    expect(made.statusCode, made.body).toBe(201);
    const given = made.json().area;
    expect(given.kitTopicIds.sort()).toEqual([internal, publicTopic].sort());
    expect(
      (await call(owner.token, "GET", "/v1/knowledge/kit-topics"))
        .json()
        .topics.map((t: { id: string }) => t.id)
        .sort(),
    ).toEqual([internal, other, publicTopic].sort());
    // Another organisation's topic can't be given.
    const stranger = await organisation();
    expect(
      (
        await call(stranger.owner.token, "PATCH", `/v1/admin/knowledge/upload-areas/${stranger.area.id}`, {
          name: "x",
          kitTopicIds: [internal],
        })
      ).statusCode,
    ).toBe(400);

    const a = await upload(
      owner.token,
      { areaId: given.id, path: "release.md", origin: "own", confirmed: true, declaration: DECLARED },
      "# Releases\n\nReleases go out on Thursdays.",
    );
    const b = await upload(
      owner.token,
      { areaId: open.id, path: "thursday.md", origin: "own", confirmed: true, declaration: DECLARED },
      "# Lunch\n\nOn Thursdays the canteen serves fish.",
    );
    await ctx.services.sql`update knowledge_documents set status = 'ready' where id = any(${[a.id, b.id]}::uuid[])`;
    const found = async (kitTopic?: { id: string; givenOnly: boolean }) =>
      (
        await orgPassages(
          ctx.services.sql,
          ctx.services.keyring,
          { tenantId: owner.user.tenantId, userId: owner.user.id },
          { query: "Thursdays", limit: 10, kitTopic },
        )
      )
        .map((h) => h.documentId)
        .sort();
    expect(await found()).toEqual([a.id, b.id].sort());
    expect(await found({ id: internal, givenOnly: false })).toEqual([a.id, b.id].sort());
    // A topic the area isn't given to reads only what is given to no topic.
    expect(await found({ id: other, givenOnly: false })).toEqual([b.id]);
    // A public topic reads only what is given to it, with what its uploader declared.
    expect(await found({ id: publicTopic, givenOnly: true })).toEqual([a.id]);
    const [hit] = await orgPassages(
      ctx.services.sql,
      ctx.services.keyring,
      { tenantId: owner.user.tenantId, userId: owner.user.id },
      { query: "Thursdays", limit: 10, kitTopic: { id: publicTopic, givenOnly: true } },
    );
    expect(hit!.origin).toBe("own");
  });
});

describe("a large upload in parts (ADR 0475)", () => {
  const parts = (token: string, id: string, method: "GET" | "POST" | "PUT", payload?: unknown, offset?: number) =>
    ctx.app.inject({
      method,
      url: `/v1/knowledge/uploads/${id}/content/parts${offset === undefined ? "" : `?offset=${offset}`}`,
      headers: {
        ...bearer(token),
        ...(Buffer.isBuffer(payload) ? { "content-type": "application/octet-stream" } : {}),
      },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });

  it("takes the parts in order, a part sent again, and reads the file once whole and as announced", async () => {
    const { owner, area } = await organisation();
    const content = Buffer.from(`# Wartung\n\n${"Filter wechseln, Druck prüfen. ".repeat(4000)}\n`);
    const sha256 = createHash("sha256").update(content).digest("hex");
    const started = await call(owner.token, "POST", "/v1/knowledge/uploads", {
      areaId: area.id,
      path: "Handbuch/wartung.md",
      size: content.length,
      origin: "own",
      confirmed: true,
      declaration: DECLARED,
    });
    const id = started.json().upload.id as string;
    // Another person can't send its parts, and an announced hash must look like one.
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await parts(trainer.token, id, "POST", { size: content.length, sha256 })).statusCode).toBe(404);
    expect((await parts(owner.token, id, "POST", { size: content.length, sha256: "x" })).statusCode).toBe(400);
    const announced = await parts(owner.token, id, "POST", { size: content.length, sha256 });
    expect(announced.json().parts).toMatchObject({ size: content.length, received: 0 });
    const half = Math.floor(content.length / 2);
    expect((await parts(owner.token, id, "PUT", content.subarray(0, half), 0)).json().parts.received).toBe(half);
    // The first part again (its answer was lost): taken again, the file stands where it did.
    expect((await parts(owner.token, id, "PUT", content.subarray(0, half), 0)).json().parts.received).toBe(half);
    // A part past where the file stands is refused, with where it stands.
    const ahead = await parts(owner.token, id, "PUT", content.subarray(half + 10), half + 10);
    expect([ahead.statusCode, ahead.json().error]).toEqual([409, "offset_mismatch"]);
    expect((await parts(owner.token, id, "GET")).json().parts.received).toBe(half);
    const last = await parts(owner.token, id, "PUT", content.subarray(half), half);
    expect(last.statusCode).toBe(202);
    expect(last.json()).toMatchObject({ parts: { done: true }, upload: { id } });
    await ctx.services.intake.idle();
    expect(await doc(id)).toMatchObject({ status: "pending", etag: sha256 });
    expect((await readdir(intakeDir()).catch(() => [])).length).toBe(0);
  });

  it("refuses a file put together that isn't the one announced", async () => {
    const { owner, area } = await organisation();
    const started = await call(owner.token, "POST", "/v1/knowledge/uploads", {
      areaId: area.id,
      path: "a.md",
      size: 10,
      origin: "own",
      confirmed: true,
      declaration: DECLARED,
    });
    const id = started.json().upload.id as string;
    const sha256 = createHash("sha256").update("0123456789").digest("hex");
    await parts(owner.token, id, "POST", { size: 10, sha256 });
    const sent = await parts(owner.token, id, "PUT", Buffer.from("9876543210"), 0);
    expect([sent.statusCode, sent.json().error]).toEqual([422, "checksum_mismatch"]);
    expect((await parts(owner.token, id, "GET")).statusCode).toBe(404);
    expect((await readdir(intakeDir()).catch(() => [])).length).toBe(0);
  });
});
