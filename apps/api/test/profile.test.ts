import { CONSENT_TEXTS } from "@academy/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  platformAccountSession,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext;
/** Someone signed in to the platform: organisations' pages, photos and pictures are for signed-in people (ADR 0337). */
let viewer: AuthResponse;
beforeAll(async () => {
  ctx = await createTestApp();
  viewer = await platformAccountSession(ctx);
}, 60_000);
afterAll(() => ctx.close());

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const upload = (u: AuthResponse, body: Buffer, type = "image/png") =>
  ctx.app.inject({
    method: "PUT",
    url: "/v1/me/avatar",
    headers: { ...bearer(u.token), "content-type": type },
    payload: body,
  });
const get = (url: string) => ctx.app.inject({ method: "GET", url, headers: bearer(viewer.token) });

describe("profile photos", () => {
  it("takes an image (checked by content), shows it to the organisation, and replaces or removes it", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");

    expect((await upload(learner, Buffer.from("<svg onload=alert(1)>"), "image/png")).statusCode).toBe(415);
    expect((await upload(learner, Buffer.alloc(2 * 1024 * 1024 + 10, 0xff))).statusCode).toBe(413);

    const first = (await upload(learner, PNG)).json().publicProfile;
    expect(first).toMatchObject({ avatarPublic: false, canList: false, listed: false });
    expect(first.avatarUrl).toMatch(
      new RegExp(`^/v1/avatars/${learner.user.tenantId}/${learner.user.id}/[\\w-]+\\.png$`),
    );
    const served = await get(first.avatarUrl);
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("image/png");
    expect(served.rawPayload.equals(PNG)).toBe(true);

    // Members see it on the account and in the people directory.
    expect((await call(learner, "GET", "/v1/me/account")).json().user.avatarUrl).toBe(first.avatarUrl);
    const people = (await call(owner, "GET", "/v1/people")).json().people;
    expect(people.find((p: { id: string }) => p.id === learner.user.id).avatarUrl).toBe(first.avatarUrl);

    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 1)]);
    const second = (await upload(learner, jpeg, "image/jpeg")).json().publicProfile;
    expect(second.avatarUrl).toMatch(/\.jpg$/);
    expect((await get(first.avatarUrl)).statusCode).toBe(404);

    expect((await call(learner, "DELETE", "/v1/me/avatar")).json().publicProfile.avatarUrl).toBeNull();
    expect((await get(second.avatarUrl)).statusCode).toBe(404);
    expect((await get("/v1/avatars/../../etc/passwd")).statusCode).toBe(404);
  });

  it("moves the photo to a new address when it stops being public", async () => {
    const owner = await signup(ctx.app);
    const shown = (await upload(owner, PNG)).json().publicProfile;
    const pub = (
      await call(owner, "PATCH", "/v1/me/public-profile", {
        avatarPublic: true,
        avatarPublicVersion: CONSENT_TEXTS.photo_public.version,
      })
    ).json().publicProfile;
    expect(pub).toMatchObject({ avatarPublic: true, avatarUrl: shown.avatarUrl });

    const hidden = (await call(owner, "PATCH", "/v1/me/public-profile", { avatarPublic: false })).json().publicProfile;
    expect(hidden.avatarPublic).toBe(false);
    expect(hidden.avatarUrl).not.toBe(shown.avatarUrl);
    expect((await get(shown.avatarUrl)).statusCode).toBe(404);
    expect((await get(hidden.avatarUrl)).rawPayload.equals(PNG)).toBe(true);
  });
});

describe("public trainer profiles", () => {
  it("lists trainers who opt in and are chosen, with their public courses, and hides them again when they opt out", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");

    // Nobody is listed until they choose to be.
    expect((await get(`/v1/public/orgs/${owner.slug}`)).json().trainers).toEqual([]);
    expect(
      (
        await call(learner, "PATCH", "/v1/me/public-profile", {
          listed: true,
          listedVersion: CONSENT_TEXTS.trainer_listing.version,
        })
      ).statusCode,
    ).toBe(403);
    expect((await call(learner, "GET", "/v1/me/public-profile")).json().publicProfile.canList).toBe(false);

    // A course of theirs the organisation offers publicly, and one it doesn't.
    const { course } = await draftCourse(ctx.app, trainer.token, "Erste Hilfe am Kind");
    await call(trainer, "POST", `/v1/courses/${course.id}/publish`);
    await call(owner, "PATCH", `/v1/courses/${course.id}/settings`, { listedPublicly: true });
    const { course: internal } = await draftCourse(ctx.app, trainer.token, "Interne Schulung");
    await call(trainer, "POST", `/v1/courses/${internal.id}/publish`);

    await upload(trainer, PNG);
    const settings = (
      await call(trainer, "PATCH", "/v1/me/public-profile", {
        listed: true,
        listedVersion: CONSENT_TEXTS.trainer_listing.version,
        headline: "Rettungssanitäterin",
        bio: "Seit 2012 in der Ausbildung.",
      })
    ).json().publicProfile;
    expect(settings).toMatchObject({
      canList: true,
      listed: true,
      headline: "Rettungssanitäterin",
      avatarPublic: false,
    });

    // Opting in makes them available; the organisation decides who appears on its page.
    expect((await get(`/v1/public/orgs/${owner.slug}`)).json().trainers).toEqual([]);
    expect((await get(`/v1/public/orgs/${owner.slug}/trainers/${trainer.user.id}`)).statusCode).toBe(404);
    await call(owner, "PATCH", "/v1/admin/organisation", { trainerIds: [trainer.user.id] });

    const catalog = (await get(`/v1/public/orgs/${owner.slug}`)).json();
    // The photo stays private until it is made public.
    expect(catalog.trainers).toEqual([
      { id: trainer.user.id, name: trainer.user.name, headline: "Rettungssanitäterin", avatarUrl: null },
    ]);

    await call(trainer, "PATCH", "/v1/me/public-profile", {
      avatarPublic: true,
      avatarPublicVersion: CONSENT_TEXTS.photo_public.version,
    });
    const detail = (await get(`/v1/public/orgs/${owner.slug}/trainers/${trainer.user.id}`)).json();
    expect(detail).toMatchObject({
      id: trainer.user.id,
      bio: "Seit 2012 in der Ausbildung.",
      organisation: { slug: owner.slug },
    });
    expect(detail.avatarUrl).toMatch(/^\/v1\/avatars\//);
    expect(detail.courses.map((c: { id: string }) => c.id)).toEqual([course.id]);

    // People who aren't listed don't exist on the public pages.
    expect((await get(`/v1/public/orgs/${owner.slug}/trainers/${learner.user.id}`)).statusCode).toBe(404);

    await call(trainer, "PATCH", "/v1/me/public-profile", { listed: false });
    expect((await get(`/v1/public/orgs/${owner.slug}`)).json().trainers).toEqual([]);
    expect((await get(`/v1/public/orgs/${owner.slug}/trainers/${trainer.user.id}`)).statusCode).toBe(404);
  });

  it("exports the profile and erases photo and listing with the person", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const photo = (await upload(trainer, PNG)).json().publicProfile.avatarUrl;
    await call(trainer, "PATCH", "/v1/me/public-profile", {
      listed: true,
      listedVersion: CONSENT_TEXTS.trainer_listing.version,
      headline: "Trainer",
      avatarPublic: true,
      avatarPublicVersion: CONSENT_TEXTS.photo_public.version,
    });

    const exported = (await call(trainer, "GET", "/v1/me/export")).json();
    expect(exported.profile).toMatchObject({ hasAvatar: true, avatarPublic: true });
    expect(exported.trainerProfile).toMatchObject({ listed: true, headline: "Trainer" });

    expect((await call(owner, "DELETE", `/v1/admin/users/${trainer.user.id}`)).statusCode).toBe(200);
    expect((await get(photo)).statusCode).toBe(404);
    expect((await get(`/v1/public/orgs/${owner.slug}`)).json().trainers).toEqual([]);
  });
});
