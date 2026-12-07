/** Checks upload format decisions on raw bytes and on handouts streamed into the course file store. */
import { randomUUID } from "node:crypto";
import { buffer } from "node:stream/consumers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import { UNSUPPORTED_FORMAT } from "../src/media/provenance-policy.js";
import { checkStoredUpload, checkUpload } from "../src/media/uploads.js";
import { bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

// A lossless 2×2 WebP and a plain-text handout with no embedded media type.
const webp = Buffer.from("UklGRhwAAABXRUJQVlA4TBAAAAAvAUAAAAdQwChg/wMR0f8A", "base64");
const notes = Buffer.from("Course notes for the workshop.\n");
const samples = [
  { label: "an unmarked WebP", name: "slide.webp", data: webp, declared: false },
  { label: "an AI-declared text file", name: "generated.txt", data: notes, declared: true },
];

describe("upload format policy", () => {
  let ctx: TestContext;
  let token: string;
  let tenantId: string;
  let courseId: string;

  beforeAll(async () => {
    ctx = await createTestApp({ contentCredentials: { ...loadConfig().contentCredentials, mode: "production" } });
    const owner = await signup(ctx.app);
    token = owner.token;
    tenantId = owner.user.tenantId;
    courseId = (await draftCourse(ctx.app, token, "Upload formats")).course.id;
  }, 60_000);

  afterAll(async () => {
    await ctx.close();
  });

  function handout(name: string, data: Buffer, declared = false) {
    return ctx.app.inject({
      method: "POST",
      url: `/v1/courses/${courseId}/files`,
      headers: {
        ...bearer(token),
        "content-type": "application/octet-stream",
        "x-file-name": name,
        ...(declared ? { "x-ai-generated": "true" } : {}),
      },
      payload: data,
    });
  }

  it.each(samples)("refuses $label in memory in production", async ({ data, declared }) => {
    await expect(checkUpload(ctx.config, data, declared)).rejects.toMatchObject({
      code: "content_credentials_unavailable",
      reason: UNSUPPORTED_FORMAT,
    });
  });

  it.each(samples)(
    "refuses $label over HTTP and removes the stored object before recording a handout",
    async (file) => {
      const store = ctx.services.store;
      const writes = vi.spyOn(store, "put");
      try {
        const response = await handout(file.name, file.data, file.declared);
        expect(response.statusCode).toBe(503);
        expect(response.json()).toMatchObject({ error: "content_credentials_unavailable" });
        const prefix = `course-files/${tenantId}/${courseId}/`;
        const keys = writes.mock.calls.map(([key]) => key).filter((key) => key.startsWith(prefix));
        expect(keys).toHaveLength(1);
        expect(await store.size(keys[0]!)).toBeNull();

        const records = await withTenant(
          ctx.services.sql,
          { tenantId },
          (tx) => tx`select id from course_files where course_id = ${courseId} and name = ${file.name}`,
        );
        expect(records).toHaveLength(0);
      } finally {
        writes.mockRestore();
      }
    },
  );

  it("preserves ordinary unmarked text in memory and as a downloadable production handout", async () => {
    expect(await checkUpload(ctx.config, notes, false)).toEqual({ data: notes, ai: false });
    const created = await handout("notes.txt", notes);
    expect(created.statusCode).toBe(201);
    const { file } = created.json();
    expect(file.aiGenerated).toBeUndefined();
    const download = await ctx.app.inject({ method: "GET", url: file.url, headers: bearer(token) });
    expect(download.statusCode).toBe(200);
    expect(download.rawPayload).toEqual(notes);
  });

  it.each(samples)("preserves the bytes and declaration of $label in test mode", async ({ data, declared }) => {
    const config = { contentCredentials: { ...ctx.config.contentCredentials, mode: "test" as const } };
    expect(await checkUpload(config, data, declared)).toEqual({ data, ai: declared });
    const store = ctx.services.store;
    const key = `test-uploads/${randomUUID()}/item`;
    await store.put(key, data);
    try {
      expect(await checkStoredUpload({ config, store }, key, data.length, declared)).toEqual({
        ai: declared,
        bytes: data.length,
        sha256: null,
      });
      expect(await buffer((await store.get(key))!)).toEqual(data);
    } finally {
      await store.deletePrefix(key);
    }
  });
});
