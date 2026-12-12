import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CONSENT_TEXTS,
  type AuthResponse,
  type CompanionNotice,
  type MentorConversation,
  type MentorStreamEvent,
  type SendMentorMessageRequest,
} from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, offerAiToLearners, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { mailNews, remindPaths, runRadar } from "../src/companion/radar.js";
import { PurposeKeys } from "../src/crypto/purpose-keys.js";

const LINKS = {
  webUrl: "https://academy.test",
  apiUrl: "https://api.academy.test",
  unsubscribe: new PurposeKeys("test-secret-for-unsubscribe-links-000000").unsubscribe,
};

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (who: { token: string }, method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

async function turn(user: AuthResponse, id: string, body: SendMentorMessageRequest) {
  const res = await call(user, "POST", `/v1/mentor/conversations/${id}/messages`, body);
  expect(res.statusCode, res.body).toBe(200);
  return res.body
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent)
    .find((e): e is Extract<MentorStreamEvent, { type: "done" }> => e.type === "done")!;
}

/** A confirmed wish about building websites; nothing fits yet. */
async function wantsWebsites(user: AuthResponse) {
  const id = (
    (await call(user, "POST", "/v1/mentor/conversations", { scope: "plan" })).json().conversation as MentorConversation
  ).id;
  await turn(user, id, { text: "I want to learn how to build a website" });
  await turn(user, id, {
    text: "Design and build pages (frontend)",
    answer: { choices: ["Design and build pages (frontend)"] },
  });
  await turn(user, id, { text: "2", answer: { scale: 2 } });
  return turn(user, id, { text: "Yes, that fits.", answer: { confirm: true } });
}

const notices = async (who: AuthResponse) =>
  (await call(who, "GET", "/v1/companion/notices")).json().notices as CompanionNotice[];
/** The radar looks at what was published from a minute ago on. */
const radar = async () => {
  await ctx.services.sql`update companion_radar_state set scanned_to = now() - interval '1 minute'`;
  return runRadar(ctx.services.sql, ctx.services.personKeys);
};

async function fixture() {
  const owner = await signup(ctx.app);
  await offerAiToLearners(ctx.app, owner);
  const trainer = await addUser(ctx.app, owner, "trainer");
  const learner = await addUser(ctx.app, owner, "student");
  const colleague = await addUser(ctx.app, owner, "student");
  return { owner, trainer, learner, colleague, tenantId: owner.user.tenantId };
}

async function publish(trainer: AuthResponse, title: string) {
  const { course } = await draftCourse(ctx.app, trainer.token, title);
  expect((await call(trainer, "POST", `/v1/courses/${course.id}/publish`, {})).statusCode).toBeLessThan(300);
  return course.id as string;
}

describe("the companion speaks up (ADR 0145)", () => {
  it("points the learner to a new course that fits their wish, once, for them alone", async () => {
    const f = await fixture();
    const done = await wantsWebsites(f.learner);
    expect(done.wish?.status).toBe("no_match");

    const course = await publish(f.trainer, "Responsive websites with CSS grid");
    await publish(f.trainer, "Kubernetes Networking");
    expect(await radar()).toBeGreaterThanOrEqual(1);
    const mine = await notices(f.learner);
    expect(mine).toEqual([
      expect.objectContaining({
        kind: "course",
        courseId: course,
        courseTitle: "Responsive websites with CSS grid",
        topic: "I want to learn how to build a website",
        read: false,
      }),
    ]);
    // Nobody else hears of it: the colleague has no wish, the owner no access to the learner's vault.
    expect(await notices(f.colleague)).toEqual([]);
    expect(await notices(f.owner)).toEqual([]);
    const [raw] = await withTenant(
      ctx.services.sql,
      { tenantId: f.tenantId, userId: f.learner.user.id },
      (tx) => tx<{ text: string }[]>`select text from companion_notices`,
    );
    expect(raw!.text).toMatch(/^penc:v1:/);

    // Once: the radar doesn't repeat itself.
    await radar();
    expect(await notices(f.learner)).toHaveLength(1);

    // The email recommends courses: promotional, so none without the person's consent (ADR 0297).
    const mailer = ctx.services.mailer as MemoryMailer;
    const person = { tenantId: f.tenantId, userId: f.learner.user.id };
    expect((await call(f.learner, "GET", "/v1/companion/memory")).json().notifyEmail).toBe(false);
    expect(await mailNews(ctx.services.sql, mailer, LINKS, person)).toBe(false);
    // Switched on, it is the consent to its text's version.
    expect((await call(f.learner, "PUT", "/v1/companion/settings", { notifyEmail: true })).json().error).toBe(
      "consent_text_changed",
    );
    const on = await call(f.learner, "PUT", "/v1/companion/settings", {
      notifyEmail: true,
      notifyEmailVersion: CONSENT_TEXTS.course_recommendations.version,
      locale: "en",
    });
    expect(on.json()).toMatchObject({ notifyEmail: true });

    // The email says there is news, never what, and carries the unsubscribe link and headers.
    expect(await mailNews(ctx.services.sql, mailer, LINKS, person)).toBe(true);
    const mail = mailer.last(f.learner.user.email)!;
    expect(mail.text).not.toContain("CSS grid");
    expect(mail.text).not.toContain("website");
    expect(mail.text).toContain("https://academy.test/mentor");
    expect(mail.text).toMatch(/https:\/\/api\.academy\.test\/v1\/unsubscribe\/v2\.course_recommendations\./);
    expect(mail.headers?.["List-Unsubscribe"]).toMatch(
      /^<https:\/\/api\.academy\.test\/v1\/unsubscribe\/v2\.course_recommendations\.[^>]+>$/,
    );
    expect(mail.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    // At most once a day.
    expect(await mailNews(ctx.services.sql, mailer, LINKS, person)).toBe(false);
  });

  it("stays quiet for a wish the learner muted, and doesn't email when they turned it off", async () => {
    const f = await fixture();
    await wantsWebsites(f.learner);
    await publish(f.trainer, "Websites for beginners");
    await radar();
    const [first] = await notices(f.learner);
    expect((await call(f.colleague, "PATCH", `/v1/companion/notices/${first!.id}`, { mute: true })).statusCode).toBe(
      404,
    );
    expect((await call(f.learner, "PATCH", `/v1/companion/notices/${first!.id}`, { mute: true })).statusCode).toBe(200);
    expect(await notices(f.learner)).toEqual([]);

    await publish(f.trainer, "Websites with HTML5");
    await radar();
    expect(await notices(f.learner)).toEqual([]);

    expect((await call(f.learner, "PUT", "/v1/companion/settings", { notifyEmail: false })).json()).toMatchObject({
      notifyEmail: false,
    });
    expect(
      await mailNews(ctx.services.sql, ctx.services.mailer, LINKS, { tenantId: f.tenantId, userId: f.learner.user.id }),
    ).toBe(false);
  });

  it("reminds a resting learning path once a week", async () => {
    const f = await fixture();
    const course = await publish(f.trainer, "Building websites with HTML and CSS");
    expect((await call(f.learner, "POST", "/v1/companion/path", { courseId: course })).statusCode).toBe(200);
    // A path added just now isn't resting.
    await remindPaths(ctx.services.sql, ctx.services.personKeys);
    expect(await notices(f.learner)).toEqual([]);

    await withTenant(
      ctx.services.sql,
      { tenantId: f.tenantId, userId: f.learner.user.id },
      (tx) => tx`update companion_path_steps set added_at = now() - interval '8 days'`,
    );
    await remindPaths(ctx.services.sql, ctx.services.personKeys);
    expect((await notices(f.learner)).map((n) => n.kind)).toEqual(["path_reminder"]);
    await remindPaths(ctx.services.sql, ctx.services.personKeys);
    expect(await notices(f.learner)).toHaveLength(1);
  });
});
