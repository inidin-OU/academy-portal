import sharp from "sharp";
import { crc32 } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, LessonPicture } from "@academy/contracts";
import { mediaBytes } from "../src/billing/plans.js";
import { sweepLessonPictures, UNUSED_DAYS } from "../src/media/lesson-picture-files.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

/**
 * Pictures trainers upload into lesson texts (ADR 0562): checked by their bytes and drawn anew without metadata,
 * named at random, counted into the media storage, listed and deleted per course, served only to whoever may open
 * the course, and swept once no lesson and no version names them.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const sql = () => ctx.services.sql;
const DAY = 86_400_000;

async function course(owner: AuthResponse) {
  const { course, lo } = await draftCourse(ctx.app, owner.token, "Hygiene");
  return { id: course.id as string, lo: lo.id as string };
}

const upload = (token: string, courseId: string, body: Buffer, type = "image/jpeg", ai = false) =>
  ctx.app.inject({
    method: "POST",
    url: `/v1/courses/${courseId}/lesson-pictures`,
    headers: { ...bearer(token), "content-type": type, ...(ai ? { "x-ai-generated": "1" } : {}) },
    payload: body,
  });

async function stored(url: string): Promise<Buffer> {
  const stream = await ctx.services.store.get(url.slice("/v1/".length));
  const parts: Buffer[] = [];
  for await (const c of stream ?? []) parts.push(c as Buffer);
  return Buffer.concat(parts);
}

/** A photo as a phone takes it: wider than kept, with the camera's owner and a place in its metadata. */
const photo = () =>
  sharp({ create: { width: 3000, height: 200, channels: 3, background: "#336699" } })
    .jpeg()
    .withExif({
      IFD0: { Copyright: "Jane Doe", Make: "PhoneMaker" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "48/1 51/1 24/1" },
    })
    .toBuffer();

/** A PNG whose header claims `width` × `height` pixels (a small file that would unpack into a huge picture). */
async function claiming(width: number, height: number): Promise<Buffer> {
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#000" } })
    .png()
    .toBuffer();
  const out = Buffer.from(png);
  out.writeUInt32BE(width, 16);
  out.writeUInt32BE(height, 20);
  out.writeUInt32BE(crc32(out.subarray(12, 29)), 29);
  return out;
}

describe("lesson pictures uploaded by trainers", () => {
  it("are drawn anew without metadata, fitted, named at random, and kept only as JPEG or PNG", async () => {
    const owner = await signup(ctx.app);
    const c = await course(owner);

    const res = await upload(owner.token, c.id, await photo());
    expect(res.statusCode, res.body).toBe(201);
    const picture = res.json().picture as LessonPicture;
    expect(picture.url).toMatch(
      new RegExp(String.raw`^/v1/lesson-pictures/${owner.user.tenantId}/${c.id}/[A-Za-z0-9_-]{16}\.jpg$`),
    );
    expect([picture.width, picture.height, picture.aiGenerated]).toEqual([2560, 171, false]);
    const kept = await stored(picture.url);
    const meta = await sharp(kept).metadata();
    expect([meta.format, meta.width, meta.exif]).toEqual(["jpeg", 2560, undefined]);
    expect(kept.includes(Buffer.from("Jane Doe"))).toBe(false);
    expect(kept.includes(Buffer.from("PhoneMaker"))).toBe(false);

    // Transparency stays: PNG. WebP comes in and is kept as JPEG.
    const clear = await sharp({ create: { width: 40, height: 30, channels: 4, background: "#ff000080" } })
      .png()
      .toBuffer();
    const png = await upload(owner.token, c.id, clear, "image/png");
    expect((png.json().picture as LessonPicture).url).toMatch(/\.png$/);
    const webp = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#00ff00" } })
      .webp()
      .toBuffer();
    const fromWebp = await upload(owner.token, c.id, webp, "image/webp");
    expect((fromWebp.json().picture as LessonPicture).url).toMatch(/\.jpg$/);

    // Served with its own type, not sniffed; counted into the organisation's media storage.
    const served = await ctx.app.inject({ method: "GET", url: picture.url, headers: bearer(owner.token) });
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("image/jpeg");
    expect(served.headers["x-content-type-options"]).toBe("nosniff");
    expect(served.headers["x-ai-generated"]).toBeUndefined();
    expect(await mediaBytes(sql(), owner.user.tenantId as string)).toBeGreaterThanOrEqual(kept.length);
    // The console's billing counts them as the portal does (console_media_bytes, migration 0557): the same sum.
    const [billing] = await sql()<{ b: string }[]>`
      select bytes::text as b from console_media_bytes(${[owner.user.tenantId as string]}::uuid[])`;
    expect(Number(billing!.b)).toBe(await mediaBytes(sql(), owner.user.tenantId as string));
    // Still with its owner's rights and a fixed search path; PUBLIC may not run it (security-definer.test.ts).
    const [fn] = await sql()<{ definer: boolean; config: string[] }[]>`
      select prosecdef as definer, proconfig as config from pg_proc where oid = 'public.console_media_bytes(uuid[])'::regprocedure`;
    expect(fn).toEqual({ definer: true, config: ["search_path=pg_catalog, public, pg_temp"] });
  });

  it("refuse markup, other kinds, unreadable files, too many pixels and too many bytes", async () => {
    const owner = await signup(ctx.app);
    const c = await course(owner);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const polyglot = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("<html><script>x</script>")]);
    const gif = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "latin1");
    for (const [body, type] of [
      [svg, "image/png"],
      [polyglot, "image/jpeg"],
      [gif, "image/png"],
      [Buffer.alloc(0), "image/jpeg"],
    ] as const) {
      const res = await upload(owner.token, c.id, body, type);
      expect(res.statusCode, `${type}: ${res.body}`).toBe(415);
    }
    // Not a type the route reads at all.
    expect((await upload(owner.token, c.id, svg, "image/svg+xml")).statusCode).toBe(415);
    const bomb = await upload(owner.token, c.id, await claiming(20_000, 20_000), "image/png");
    expect(bomb.statusCode, bomb.body).toBe(413);
    expect(bomb.json().error).toBe("image_too_large");
    const huge = await upload(owner.token, c.id, Buffer.alloc(10 * 1024 * 1024 + 4096, 1), "image/jpeg");
    expect(huge.statusCode).toBe(413);
    // Nothing was kept.
    expect(await sql()`select 1 from lesson_pictures where course_id = ${c.id}`).toHaveLength(0);
  });

  it("are a trainer's of their own organisation's courses; a learner or another organisation can't add one", async () => {
    const owner = await signup(ctx.app);
    const c = await course(owner);
    const learner = await addUser(ctx.app, owner, "student");
    const other = await signup(ctx.app);
    const body = await photo();
    expect((await upload(learner.token, c.id, body)).statusCode).toBe(403);
    expect((await upload(other.token, c.id, body)).statusCode).toBe(404);
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/courses/${c.id}/lesson-pictures`,
          headers: bearer(other.token),
        })
      ).statusCode,
    ).toBe(404);
  });

  it("say when a model made them, and show it when served", async () => {
    const owner = await signup(ctx.app);
    const c = await course(owner);
    const res = await upload(owner.token, c.id, await photo(), "image/jpeg", true);
    const picture = res.json().picture as LessonPicture;
    expect(picture.aiGenerated).toBe(true);
    const served = await ctx.app.inject({ method: "GET", url: picture.url, headers: bearer(owner.token) });
    expect(served.headers["x-ai-generated"]).toBe("1");
    expect(served.headers["access-control-expose-headers"]).toContain("x-ai-generated");
  });

  it("are listed with where they are used, and deleted at once", async () => {
    const owner = await signup(ctx.app);
    const c = await course(owner);
    const picture = (await upload(owner.token, c.id, await photo())).json().picture as LessonPicture;
    await sql()`update learning_objects set content = content || ${sql().json({ body: `![A sink](${picture.url})` })} where id = ${c.lo}`;
    const list = await ctx.app.inject({
      method: "GET",
      url: `/v1/courses/${c.id}/lesson-pictures`,
      headers: bearer(owner.token),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().pictures).toEqual([
      expect.objectContaining({ id: picture.id, url: picture.url, lessons: 1, inVersion: false, source: "upload" }),
    ]);
    const gone = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/courses/${c.id}/lesson-pictures/${picture.id}`,
      headers: bearer(owner.token),
    });
    expect(gone.statusCode).toBe(204);
    expect(await ctx.services.store.size(picture.url.slice("/v1/".length))).toBeNull();
    expect((await ctx.app.inject({ method: "GET", url: picture.url, headers: bearer(owner.token) })).statusCode).toBe(
      404,
    );
  });

  it("are swept once no lesson, trashed lesson, version or open revision of the organisation has named them for 30 days", async () => {
    const owner = await signup(ctx.app);
    const c = await course(owner);
    const make = async () => (await upload(owner.token, c.id, await photo())).json().picture as LessonPicture;
    const [unused, inLesson, inTrash, inVersion] = [await make(), await make(), await make(), await make()];
    // A translated course of the organisation names it after the original dropped it; a revision waits for review;
    // only another organisation's lesson names the last one.
    const [inTranslation, inRevision, elsewhere] = [await make(), await make(), await make()];
    const name = (p: LessonPicture) => `![x](${p.url})`;
    // The sweep is given the times it runs at, before any picture of the other tests was made (those it leaves
    // alone as younger than a day); these are made 2 days before its first run.
    const start = new Date("2026-01-01T12:00:00Z");
    await sql()`update lesson_pictures set created_at = ${new Date(start.getTime() - 2 * DAY)} where course_id = ${c.id}`;
    await sql()`update learning_objects set content = content || ${sql().json({ body: `${name(inLesson)}` })} where id = ${c.lo}`;
    const [mod] = await sql()<{ moduleId: string }[]>`select module_id from learning_objects where id = ${c.lo}`;
    await sql()`
      insert into learning_objects (tenant_id, module_id, type, title, position, content, trashed_at)
      values (${owner.user.tenantId}, ${mod!.moduleId}, 'reading', 'Old', 9, ${sql().json({ body: name(inTrash) })}, now())`;
    await sql()`
      insert into course_versions (tenant_id, course_id, number, snapshot, content_hash)
      values (${owner.user.tenantId}, ${c.id}, 99, ${sql().json({ modules: [{ learningObjects: [{ content: { body: name(inVersion) } }] }] })}, 'x')`;
    const translation = await course(owner);
    await sql()`update learning_objects set content = ${sql().json({ body: name(inTranslation) })} where id = ${translation.lo}`;
    await sql()`
      insert into lesson_revisions (tenant_id, course_id, learning_object_id, status, body)
      values (${owner.user.tenantId}, ${c.id}, ${c.lo}, 'ready', ${name(inRevision)})`;
    const other = await signup(ctx.app);
    const theirs = await course(other);
    await sql()`update learning_objects set content = ${sql().json({ body: name(elsewhere) })} where id = ${theirs.lo}`;

    expect(await sweepLessonPictures(sql(), ctx.services.store, start)).toBe(0);
    const marked = await sql()<{ id: string }[]>`
      select id from lesson_pictures where course_id = ${c.id} and unreferenced_since is not null`;
    expect(marked.map((m) => m.id).sort()).toEqual([unused.id, elsewhere.id].sort());
    // Not removed before its 30 days are over.
    expect(await sweepLessonPictures(sql(), ctx.services.store, new Date(start.getTime() + DAY))).toBe(0);
    const later = new Date(start.getTime() + (UNUSED_DAYS + 1) * DAY);
    expect(await sweepLessonPictures(sql(), ctx.services.store, later)).toBe(2);
    const left = await sql()<{ id: string }[]>`select id from lesson_pictures where course_id = ${c.id} order by id`;
    expect(left.map((l) => l.id).sort()).toEqual(
      [inLesson.id, inTrash.id, inVersion.id, inTranslation.id, inRevision.id].sort(),
    );
    expect(await ctx.services.store.size(unused.url.slice("/v1/".length))).toBeNull();
  });
});
