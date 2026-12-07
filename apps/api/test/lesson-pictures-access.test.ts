import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import type { Claims } from "../src/auth/plugin.js";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  platformAccountSession,
  signup,
  type TestContext,
} from "./helpers.js";

/**
 * Who sees a lesson's picture (ADR 0409 addendum 2026-12-03): whoever may open the course's lessons, a guest from an
 * LMS only in its launched course, and whoever may open a course of the same organisation that names the picture.
 * Everyone else gets 404, as for a picture that doesn't exist; nobody signed out gets anything.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const sql = () => ctx.services.sql;
const get = (url: string, headers: Record<string, string> = {}) => ctx.app.inject({ method: "GET", url, headers });

async function course(owner: AuthResponse, title: string, publish: boolean) {
  const { course, lo } = await draftCourse(ctx.app, owner.token, title);
  const published = publish
    ? await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) })
    : null;
  expect(published?.statusCode ?? 200, published?.body).toBeLessThan(300);
  return { id: course.id as string, lo: lo.id as string };
}

/** A picture of the course in the store, at its address. */
async function picture(tenantId: string, courseId: string): Promise<string> {
  const name = randomBytes(12).toString("base64url");
  const path = `${tenantId}/${courseId}/${name}.png`;
  await ctx.services.store.put(`lesson-pictures/${path}`, Buffer.from("\x89PNG\r\n\x1a\npicture"));
  return `/v1/lesson-pictures/${path}`;
}

/** The lesson's text shows the picture. */
const show = (lo: string, url: string) =>
  sql()`update learning_objects set content = content || ${sql().json({ body: `Look:\n\n![A diagram](${url})` })} where id = ${lo}`;

describe("lesson pictures", () => {
  it("are seen by whoever may open the course's lessons, and by nobody else", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId!;
    const open = await course(owner, "Open course", true);
    const draft = await course(owner, "Draft course", false);
    const learner = await addUser(ctx.app, owner, "student");
    const trainer = await addUser(ctx.app, owner, "trainer");
    const inOpen = await picture(tenantId, open.id);
    const inDraft = await picture(tenantId, draft.id);
    await show(open.lo, inOpen);
    await show(draft.lo, inDraft);

    // A learner of the open course sees its picture, with its type, not sniffed, kept privately for a while.
    const seen = await get(inOpen, bearer(learner.token));
    expect(seen.statusCode, seen.body).toBe(200);
    expect(seen.headers["content-type"]).toBe("image/png");
    expect(seen.headers["x-content-type-options"]).toBe("nosniff");
    expect(seen.headers["cache-control"]).toBe("private, max-age=600");
    // A course not open to them (a draft): as if there were no picture.
    const hidden = await get(inDraft, bearer(learner.token));
    expect(hidden.statusCode).toBe(404);
    expect(hidden.headers["cache-control"]).toBe("no-store");
    expect(hidden.body).not.toContain("picture");
    // Whoever teaches in the organisation sees both, as the course studio shows the draft.
    for (const url of [inOpen, inDraft]) expect((await get(url, bearer(trainer.token))).statusCode).toBe(200);
    // Signed out: nothing.
    expect((await get(inOpen)).statusCode).toBe(401);
    // An address that isn't a lesson picture's, or one of a picture that isn't there.
    expect((await get(`/v1/lesson-pictures/${tenantId}/${open.id}/../x.png`, bearer(trainer.token))).statusCode).toBe(
      404,
    );
    expect((await get(inOpen.replace(/[^/]+\.png$/, "AAAAAAAAAAAAAAAA.png"), bearer(trainer.token))).statusCode).toBe(
      404,
    );
  });

  it("are never another organisation's, whatever its courses name", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId!;
    const open = await course(owner, "Open course", true);
    const url = await picture(tenantId, open.id);
    await show(open.lo, url);

    const other = await signup(ctx.app);
    const otherTrainer = await addUser(ctx.app, other, "trainer");
    const otherLearner = await addUser(ctx.app, other, "student");
    // Its own open course naming the picture opens nothing either.
    const theirs = await course(other, "Copied text", true);
    await show(theirs.lo, url);
    for (const who of [other, otherTrainer, otherLearner]) {
      const res = await get(url, bearer(who.token));
      expect(res.statusCode, who.user.email).toBe(404);
    }
    // A platform account without a membership in the organisation: nothing.
    const account = await platformAccountSession(ctx);
    expect((await get(url, bearer(account.token))).statusCode).toBe(404);
  });

  it("are seen through another course of the organisation that names them, only by whoever may open that one", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId!;
    const source = await course(owner, "Source (draft)", false);
    const copy = await course(owner, "Translated copy", true);
    const unopened = await course(owner, "Unpublished copy", false);
    const learner = await addUser(ctx.app, owner, "student");
    const url = await picture(tenantId, source.id);

    // Only an unpublished course names it: the learner may open neither.
    await show(unopened.lo, url);
    expect((await get(url, bearer(learner.token))).statusCode).toBe(404);
    // The open copy names it: the learner sees it there.
    await show(copy.lo, url);
    expect((await get(url, bearer(learner.token))).statusCode).toBe(200);
  });

  it("are seen by a guest from an LMS only in the course it launched", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId!;
    const a = await course(owner, "Course A", true);
    const b = await course(owner, "Course B", true);
    const learner = await addUser(ctx.app, owner, "student");
    const inA = await picture(tenantId, a.id);
    const inB = await picture(tenantId, b.id);
    await show(a.lo, inA);
    await show(b.lo, inB);
    const guest = (lms: Claims["lms"]) =>
      ctx.app.jwt.sign({
        sub: learner.user.id,
        tid: tenantId,
        roles: ["student"],
        name: "LMS learner",
        email: learner.user.email,
        lms,
      } as Claims);

    const inLaunched = guest({ course: b.id });
    expect((await get(inB, bearer(inLaunched))).statusCode).toBe(200);
    expect((await get(inA, bearer(inLaunched))).statusCode).toBe(404);
    // Course B's lesson naming A's picture lets the guest see it there.
    await show(b.lo, inA);
    expect((await get(inA, bearer(inLaunched))).statusCode).toBe(200);
    // An LMS instructor choosing a course has none.
    expect((await get(inB, bearer(guest({ picker: true })))).statusCode).toBe(404);
  });
});
