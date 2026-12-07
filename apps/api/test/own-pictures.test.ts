import sharp from "sharp";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { lessonPictures } from "../src/knowledge/own-pictures.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { pdf } from "./file-fixtures.js";

/** Pictures of own material kept with the index and shown in courses (ADR 0409). */

let ctx: TestContext;
let docling: Server;
let embedded = "";

/** docling-serve stand-in: every file reads as a short process description with one diagram. */
function fakeDocling(): Promise<string> {
  docling = createServer((req, res) => {
    const json = (body: unknown) =>
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.method === "POST" && req.url === "/v1/convert/file/async") {
      req.resume();
      req.on("end", () => json({ task_id: "t1", task_status: "pending" }));
      return;
    }
    if (req.url === "/v1/status/poll/t1") return json({ task_id: "t1", task_status: "success" });
    if (req.url === "/v1/result/t1")
      return json({
        status: "success",
        document: {
          md_content: `# Release process\n\nEvery release goes through three steps.\n\n${embedded}\n\nShip on Thursdays.`,
        },
      });
    res.writeHead(404).end();
  });
  return new Promise((resolve) =>
    docling.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(docling.address() as AddressInfo).port}`)),
  );
}

beforeAll(async () => {
  const doclingUrl = await fakeDocling();
  const diagram = await sharp({ create: { width: 240, height: 160, channels: 3, background: "#3366cc" } })
    .png()
    .toBuffer();
  embedded = `![Image](data:image/png;base64,${diagram.toString("base64")})`;
  const base = loadConfig();
  ctx = await createTestApp({ knowledge: { ...base.knowledge, doclingUrl } });
  ctx.services.intake.describePicturesWith(async () => ({
    kind: "diagram",
    description: "The release process: build, review, ship",
    text: "Build → Review → Ship",
  }));
}, 60_000);
afterAll(async () => {
  await ctx.close();
  docling.close();
});

const call = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(token),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });

async function upload(token: string, areaId: string, path: string, origin: string) {
  const file = pdf("Release process");
  const started = await call(token, "POST", "/v1/knowledge/uploads", {
    areaId,
    path,
    size: file.length,
    origin,
    ...(origin === "licensed_analysis" ? {} : { confirmed: true, declaration: "Ours." }),
  });
  expect(started.statusCode, started.body).toBe(201);
  const id = started.json().upload.id as string;
  const sent = await ctx.app.inject({
    method: "PUT",
    url: `/v1/knowledge/uploads/${id}/content`,
    headers: { ...bearer(token), "content-type": "application/octet-stream" },
    payload: file,
  });
  expect(sent.statusCode, sent.body).toBe(202);
  await ctx.services.intake.idle();
  await ctx.services.sql`update knowledge_documents set status = 'ready' where id = ${id}`;
  return id;
}

describe("pictures of own material", () => {
  it("are kept sealed with an own document's index, become lesson pictures, and only for the organisation and topic that may", async () => {
    const owner = await signup(ctx.app);
    await ctx.services.sql`update tenants set knowledge_sources = true where id = ${owner.user.tenantId}`;
    const area = (await call(owner.token, "POST", "/v1/admin/knowledge/upload-areas", { name: "Processes" })).json()
      .area as { id: string };

    const own = await upload(owner.token, area.id, "release.pdf", "own");
    const [kept] = await ctx.services.sql<
      { id: string; storageKey: string; alt: string }[]
    >`select id, storage_key, alt from knowledge_document_pictures where document_id = ${own}`;
    expect(kept!.alt).toBe("The release process: build, review, ship");
    // The stored bytes are sealed, not a PNG.
    const stored = await ctx.services.store.get(kept!.storageKey);
    const bytes: Buffer[] = [];
    for await (const c of stored!) bytes.push(c as Buffer);
    expect(Buffer.concat(bytes).subarray(1, 4).toString("latin1")).not.toBe("PNG");
    // Its passage names it.
    const passages = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from knowledge_document_chunks where document_id = ${own}`;
    expect(passages[0]!.n).toBeGreaterThan(0);

    // Material for analysis only keeps none.
    const bought = await upload(owner.token, area.id, "norm.pdf", "licensed_analysis");
    expect(
      (await ctx.services.sql`select 1 from knowledge_document_pictures where document_id = ${bought}`).length,
    ).toBe(0);

    // A course shows it under the portal's own address, to whoever may open the course.
    const deps = { sql: ctx.services.sql, keyring: ctx.services.keyring, store: ctx.services.store };
    const courseId = (await draftCourse(ctx.app, owner.token, "Releases")).course.id as string;
    expect((await call(owner.token, "POST", `/v1/courses/${courseId}/publish`)).statusCode).toBeLessThan(300);
    const lesson = await lessonPictures(
      deps,
      owner.user.tenantId,
      courseId,
      `Look:\n\n![The release process](knowledge-picture:${kept!.id})`,
    );
    const url = /\]\((\/v1\/lesson-pictures\/[^)]+)\)/.exec(lesson)![1]!;
    const learner = await addUser(ctx.app, owner, "student");
    const served = await ctx.app.inject({ method: "GET", url, headers: bearer(learner.token) });
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("image/png");
    expect(served.rawPayload.subarray(1, 4).toString("latin1")).toBe("PNG");
    // With its row (ADR 0562): counted into the media storage, swept once no lesson names it.
    const rows = await ctx.services.sql<{ source: string; storageKey: string }[]>`
      select source, storage_key from lesson_pictures where course_id = ${courseId}`;
    expect(rows).toEqual([{ source: "knowledge", storageKey: url.slice("/v1/".length) }]);

    // Another organisation's course can't take it; a public topic it isn't given to can't either.
    const other = await signup(ctx.app);
    expect(
      await lessonPictures(
        deps,
        other.user.tenantId,
        courseId,
        `![The release process](knowledge-picture:${kept!.id})`,
      ),
    ).toBe("*The release process*");
    expect(
      await lessonPictures(
        deps,
        owner.user.tenantId,
        courseId,
        `![The release process](knowledge-picture:${kept!.id})`,
        { id: crypto.randomUUID(), givenOnly: true },
      ),
    ).toBe("*The release process*");
    // Without the store (a course of the platform's), only the words.
    expect(await lessonPictures(null, owner.user.tenantId, courseId, `![x](knowledge-picture:${kept!.id})`)).toBe(
      "*x*",
    );

    // A new version replaces the pictures.
    await upload(owner.token, area.id, "release.pdf", "own");
    const now = await ctx.services.sql<
      { id: string }[]
    >`select id from knowledge_document_pictures where document_id = ${own}`;
    expect(now.map((p) => p.id)).not.toContain(kept!.id);
    expect(await ctx.services.store.size(kept!.storageKey)).toBeNull();
  });
});
