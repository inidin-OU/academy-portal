import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, publishOrganisation, signup, type TestContext } from "./helpers.js";
import { drain, pipelineFor, uploadVideo } from "./media-helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const upload = (u: AuthResponse, courseId: string, body: Buffer, type = "image/png") =>
  ctx.app.inject({
    method: "PUT",
    url: `/v1/courses/${courseId}/cover`,
    headers: { ...bearer(u.token), "content-type": type },
    payload: body,
  });

async function course(owner: AuthResponse) {
  const c = (await call(owner, "POST", "/v1/courses", { title: "Erste Hilfe", summary: "Leben retten" })).json().course;
  const m = (await call(owner, "POST", `/v1/courses/${c.id}/modules`, { title: "Grundlagen" })).json().module;
  return { course: c, module: m };
}

describe("course covers", () => {
  it("takes JPEG, PNG or WebP images (checked by content), serves them and replaces them", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { course: c } = await course(owner);
    expect(c.coverUrl).toBeNull();

    expect((await upload(learner, c.id, PNG)).statusCode).toBe(403);
    expect(
      (await upload(owner, c.id, Buffer.from("<html><script>alert(1)</script></html>"), "image/png")).statusCode,
    ).toBe(415);
    expect((await upload(owner, c.id, Buffer.alloc(5 * 1024 * 1024 + 10, 0xff))).statusCode).toBe(413);
    // JSON instead of the image's bytes: the wrong media type, not an error of ours; also for a logo and a photo.
    for (const url of [`/v1/courses/${c.id}/cover`, "/v1/admin/organisation/logo", "/v1/me/avatar"]) {
      const json = await ctx.app.inject({
        method: "PUT",
        url,
        headers: { ...bearer(owner.token), "content-type": "application/json" },
        payload: {},
      });
      expect(json.statusCode, `${url}: ${json.body}`).toBe(415);
      expect(json.json().error).toBe("unsupported_media_type");
    }

    const first = (await upload(owner, c.id, PNG)).json().course;
    expect(first.coverUrl).toMatch(/^\/v1\/covers\/[0-9a-f-]+\/[0-9a-f-]+\/[\w-]+\.png$/);
    // Covers need the session (ADR 0337).
    expect((await ctx.app.inject({ method: "GET", url: first.coverUrl })).statusCode).toBe(401);
    const served = await ctx.app.inject({ method: "GET", url: first.coverUrl, headers: bearer(learner.token) });
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("image/png");
    expect(served.rawPayload.equals(PNG)).toBe(true);

    // Replacing removes the old file; the course list shows the new one.
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 1)]);
    const second = (await upload(owner, c.id, jpeg, "image/jpeg")).json().course;
    expect(second.coverUrl).toMatch(/\.jpg$/);
    expect(
      (await ctx.app.inject({ method: "GET", url: first.coverUrl, headers: bearer(learner.token) })).statusCode,
    ).toBe(404);
    const listed = (await call(owner, "GET", "/v1/courses")).json().courses.find((x: { id: string }) => x.id === c.id);
    expect(listed.coverUrl).toBe(second.coverUrl);

    expect((await call(owner, "DELETE", `/v1/courses/${c.id}/cover`)).json().course.coverUrl).toBeNull();
    expect(
      (await ctx.app.inject({ method: "GET", url: second.coverUrl, headers: bearer(learner.token) })).statusCode,
    ).toBe(404);
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/covers/../../etc/passwd", headers: bearer(learner.token) }))
        .statusCode,
    ).toBe(404);

    // Another organisation can't touch it.
    const other = await signup(ctx.app);
    expect((await upload(other, c.id, PNG)).statusCode).toBe(404);
  });

  it("uses one of the course's videos as preview, its frame as cover, and shows both in the catalog", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const { course: c, module: m } = await course(owner);
    const { course: elsewhere } = await course(owner);
    const { video } = await uploadVideo(ctx.app, owner.token, m.id, { title: "Seitenlage" });
    await drain(pipelineFor(ctx.services));

    expect(
      (await call(owner, "PUT", `/v1/courses/${elsewhere.id}/preview-video`, { videoAssetId: video.id })).json().error,
    ).toBe("not_a_course_video");
    const withPreview = (
      await call(owner, "PUT", `/v1/courses/${c.id}/preview-video`, { videoAssetId: video.id })
    ).json().course;
    expect(withPreview.previewVideoId).toBe(video.id);
    expect(withPreview.coverUrl).toMatch(/\.jpg$/); // the video's frame, as there was no cover yet

    await call(owner, "POST", `/v1/courses/${c.id}/publish`);
    await call(owner, "PATCH", `/v1/courses/${c.id}/settings`, { listedPublicly: true });
    const catalog = (
      await ctx.app.inject({ method: "GET", url: `/v1/public/orgs/${owner.slug}`, headers: bearer(owner.token) })
    ).json();
    expect(catalog.courses[0].coverUrl).toBe(withPreview.coverUrl);
    const detail = (
      await ctx.app.inject({
        method: "GET",
        url: `/v1/public/orgs/${owner.slug}/courses/${c.id}`,
        headers: bearer(owner.token),
      })
    ).json();
    expect(detail.previewVideo.playbackUrl).toMatch(/^\/v1\/media\/.+\/hls\/master\.m3u8$/);
    // The preview plays only signed in (ADR 0337).
    expect((await ctx.app.inject({ method: "GET", url: detail.previewVideo.playbackUrl })).statusCode).toBe(401);
    expect(
      (await ctx.app.inject({ method: "GET", url: detail.previewVideo.playbackUrl, headers: bearer(owner.token) }))
        .statusCode,
    ).toBe(200);

    const removed = (await call(owner, "PUT", `/v1/courses/${c.id}/preview-video`, { videoAssetId: null })).json()
      .course;
    expect(removed.previewVideoId).toBeNull();
    expect(removed.coverUrl).toBe(withPreview.coverUrl); // the cover stays
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/public/orgs/${owner.slug}/courses/${c.id}`,
          headers: bearer(owner.token),
        })
      ).json().previewVideo,
    ).toBeNull();
  }, 120_000);
});
