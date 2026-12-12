// Unproven consents and promotional email with its unsubscribe link (ADR 0297); restriction by purpose is in
// person-rights-k1-restriction.test.ts.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONSENT_TEXTS, type AuthResponse, type MyRightsView } from "@academy/contracts";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  offerAiToLearners,
  platformJobRunner,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { unsubscribeToken, unsubscribeTokenV1 } from "../src/mail/unsubscribe.js";
import { rekeyPrivatePhotos } from "../src/compliance/consents.js";
import type { PlatformJobRunner } from "../src/ops/platform-jobs.js";
import { PurposeKeys } from "../src/crypto/purpose-keys.js";

/** The corrections of ADR 0297: unproven consents, promotional mail with unsubscribing. */

let ctx: TestContext;
let mailer: MemoryMailer;
// oxlint-disable-next-line eslint/no-unused-vars -- set in beforeAll; this part runs no jobs.
let runner: PlatformJobRunner;
beforeAll(async () => {
  ctx = await createTestApp();
  mailer = ctx.services.mailer as MemoryMailer;
  runner = platformJobRunner(ctx);
}, 60_000);
afterAll(() => ctx.close());

type Who = AuthResponse | string;
const tokenOf = (u: Who) => (typeof u === "string" ? u : u.token);
const call = (u: Who, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(tokenOf(u)), ...(payload ? { payload } : {}) });
const rights = async (u: Who) => (await call(u, "GET", "/v1/me/rights")).json() as MyRightsView;
const sql = () => ctx.services.sql;

/** An organisation with two adult learners and a published course with a quiz. */
async function school() {
  const owner = await signup(ctx.app);
  await offerAiToLearners(ctx.app, owner);
  const learner = await addUser(ctx.app, owner, "student");
  const other = await addUser(ctx.app, owner, "student");
  const course = (await call(owner, "POST", "/v1/courses", { title: "Erste Hilfe", summary: "Basics" })).json().course;
  const module = (await call(owner, "POST", `/v1/courses/${course.id}/modules`, { title: "Alles" })).json().module;
  const quiz = (
    await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "quiz",
      title: "Quiz",
      skillTags: ["aid.basics"],
      content: {
        questions: [
          {
            id: "q1",
            prompt: "?",
            options: [
              { id: "a", text: "A" },
              { id: "b", text: "B" },
            ],
            correctOptionIds: ["a"],
            explanation: "A",
          },
        ],
      },
    })
  ).json().learningObject;
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  return { owner, learner, other, course, quiz, tenantId: owner.user.tenantId };
}

describe("consents without their words (ADR 0297, question 7)", () => {
  it("are switched off with what they allowed, kept as history, and can be given anew", async () => {
    const { owner, learner, tenantId } = await school();
    const uid = learner.user.id;
    // As migration 0352 carried them over: four choices made before, with no text on record.
    await sql()`update users set avatar_public = true, avatar_key = ${`avatars/${tenantId}/${uid}/old.png`}, contact_consent_at = now(),
      keep_speaking_recordings = true, keep_speaking_recordings_set_at = now() where id = ${uid}`;
    await sql()`insert into trainer_profiles (user_id, tenant_id, listed) values (${uid}, ${tenantId}, true) on conflict (user_id) do update set listed = true`;
    for (const kind of ["photo_public", "trainer_listing", "organisation_offers", "keep_recordings"]) {
      await sql()`insert into person_consents (tenant_id, user_id, kind, text_version, given_via) values (${tenantId}, ${uid}, ${kind}, 'unrecorded', 'migration')`;
    }
    // A consent with its words stays: the owner's public photo, given to the current text.
    expect(
      (
        await call(owner, "PATCH", "/v1/me/public-profile", {
          avatarPublic: true,
          avatarPublicVersion: CONSENT_TEXTS.photo_public.version,
        })
      ).statusCode,
    ).toBe(200);

    // The migration's own block, run again on these rows.
    const migration = readFileSync(
      new URL("../migrations/0354_unproven_consents_promotional_mail_restriction_by_purpose.sql", import.meta.url),
      "utf8",
    );
    const block = migration.slice(
      migration.indexOf("-- <suspend-unproven>"),
      migration.indexOf("-- </suspend-unproven>"),
    );
    expect(block.length).toBeGreaterThan(200);
    await sql().unsafe(block);

    const [u] = await sql()<
      { avatarPublic: boolean; contactConsentAt: Date | null; keepSpeakingRecordings: boolean }[]
    >`
      select avatar_public, contact_consent_at, keep_speaking_recordings from users where id = ${uid}`;
    expect(u).toEqual({ avatarPublic: false, contactConsentAt: null, keepSpeakingRecordings: false });
    expect(
      (await sql()<{ listed: boolean }[]>`select listed from trainer_profiles where user_id = ${uid}`)[0]?.listed,
    ).toBe(false);
    const records = await sql()<
      { kind: string; withdrawnVia: string | null }[]
    >`select kind, withdrawn_via from person_consents where user_id = ${uid} order by kind`;
    expect(records.every((r) => r.withdrawnVia === "unproven")).toBe(true);
    expect(records).toHaveLength(4);
    // Nothing deleted: the records stay, the owner's proven consent too.
    expect((await call(owner, "GET", "/v1/me/public-profile")).json().publicProfile.avatarPublic).toBe(true);

    // The photo moves to a new private address; the file itself stays.
    expect((await sql()`select 1 from avatar_rekeys where user_id = ${uid}`).length).toBe(1);
    await rekeyPrivatePhotos({ sql: sql(), store: ctx.services.store });
    const [moved] = await sql()<{ avatarKey: string }[]>`select avatar_key from users where id = ${uid}`;
    expect(moved!.avatarKey).not.toBe(`avatars/${tenantId}/${uid}/old.png`);
    expect(moved!.avatarKey).toMatch(new RegExp(`^avatars/${tenantId}/${uid}/`));

    // The person sees why, and agrees anew with the current text if they want.
    const view = await rights(learner);
    const offers = view.consents.find((c) => c.kind === "keep_recordings")!;
    expect(offers).toMatchObject({ given: false, suspendedAt: expect.any(String) });
    expect(view.history.filter((h) => h.withdrawnVia === "unproven")).toHaveLength(4);
    const again = (
      await call(learner, "PUT", "/v1/me/consents/keep_recordings", {
        given: true,
        version: CONSENT_TEXTS.keep_recordings.version,
      })
    ).json() as MyRightsView;
    expect(again.consents.find((c) => c.kind === "keep_recordings")).toMatchObject({
      given: true,
      suspendedAt: null,
      version: CONSENT_TEXTS.keep_recordings.version,
    });
  });
});

describe("promotional email and the unsubscribe link (ADR 0297, question 11)", () => {
  async function subscribed() {
    const s = await school();
    const on = await call(s.learner, "PUT", "/v1/me/consents/course_recommendations", {
      given: true,
      version: CONSENT_TEXTS.course_recommendations.version,
      membershipId: s.learner.user.id,
    });
    expect(on.statusCode, on.body).toBe(200);
    return s;
  }
  /** The token of an email sent now, under the consent in force. */
  const tokenNow = async (userId: string, kind: "course_recommendations" | "organisation_offers") => {
    const [c] = await sql()<
      { id: string }[]
    >`select id from person_consents where user_id = ${userId} and kind = ${kind} and withdrawn_at is null`;
    return unsubscribeToken(ctx.config.keys.unsubscribe, userId, kind, c?.id ?? "00000000-0000-4000-8000-000000000000");
  };
  const consentOf = async (userId: string, kind: string) =>
    (
      await sql()<
        { withdrawnVia: string | null; withdrawnAt: Date | null }[]
      >`select withdrawn_via, withdrawn_at from person_consents where user_id = ${userId} and kind = ${kind} order by given_at desc limit 1`
    )[0];

  it("switches off that email for that person only, without signing in, and again idempotently", async () => {
    const { learner, other } = await subscribed();
    expect(
      (
        await call(other, "PUT", "/v1/me/consents/course_recommendations", {
          given: true,
          version: CONSENT_TEXTS.course_recommendations.version,
          membershipId: other.user.id,
        })
      ).statusCode,
    ).toBe(200);
    await call(learner, "PUT", "/v1/me/consents/keep_recordings", {
      given: true,
      version: CONSENT_TEXTS.keep_recordings.version,
      membershipId: learner.user.id,
    });
    const token = await tokenNow(learner.user.id, "course_recommendations");

    const done = await ctx.app.inject({
      method: "GET",
      url: `/v1/unsubscribe/${token}`,
      headers: { "accept-language": "de" },
    });
    expect(done.statusCode).toBe(200);
    expect(done.headers["content-type"]).toMatch(/^text\/html/);
    // A page without personal data.
    expect(done.body).not.toContain(learner.user.email);
    expect(done.body).not.toContain(learner.user.name);
    expect(await consentOf(learner.user.id, "course_recommendations")).toMatchObject({
      withdrawnVia: "unsubscribe_link",
    });
    expect((await call(learner, "GET", "/v1/companion/memory")).json().notifyEmail).toBe(false);
    // Nothing else changed: their other consent, and the other person's.
    expect(await consentOf(learner.user.id, "keep_recordings")).toMatchObject({ withdrawnAt: null });
    expect(await consentOf(other.user.id, "course_recommendations")).toMatchObject({ withdrawnAt: null });

    // Again, and as RFC 8058's one-click POST: the same answer, nothing more happens.
    expect((await ctx.app.inject({ method: "GET", url: `/v1/unsubscribe/${token}` })).statusCode).toBe(200);
    const post = await ctx.app.inject({
      method: "POST",
      url: `/v1/unsubscribe/${token}`,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: "List-Unsubscribe=One-Click",
    });
    expect(post.statusCode).toBe(200);
    expect(
      (
        await sql()`select 1 from person_consents where user_id = ${learner.user.id} and kind = 'course_recommendations'`
      ).length,
    ).toBe(1);
  });

  it("refuses tampered tokens, and a token for one email or person changes no other", async () => {
    const { learner, other } = await subscribed();
    const good = await tokenNow(learner.user.id, "course_recommendations");
    const tampered = good.slice(0, -2) + (good.endsWith("AA") ? "BB" : "AA");
    const swapped = good.replace(learner.user.id, other.user.id);
    const otherKey = unsubscribeToken(
      new PurposeKeys("another-secret-of-at-least-32-characters!!").unsubscribe,
      learner.user.id,
      "course_recommendations",
      good.split(".")[3]!,
    );
    for (const t of [tampered, swapped, otherKey, "v1.course_recommendations.x.y", "nonsense"]) {
      const res = await ctx.app.inject({ method: "GET", url: `/v1/unsubscribe/${encodeURIComponent(t)}` });
      expect(res.statusCode, t).toBe(404);
    }
    // Another kind's token leaves this consent alone.
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/unsubscribe/${await tokenNow(learner.user.id, "organisation_offers")}`,
        })
      ).statusCode,
    ).toBe(200);
    expect(await consentOf(learner.user.id, "course_recommendations")).toMatchObject({ withdrawnAt: null });
    expect(await consentOf(other.user.id, "course_recommendations")).toBeUndefined();
  });

  it("gives the organisation's offers the link and the one-click headers; service emails carry none", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const buyer = await catalogLearner(ctx, owner.slug, { contactConsent: true });
    const voucher = await call(owner, "POST", "/v1/admin/vouchers", { userId: buyer.user.id, percentOff: 10 });
    expect(voucher.statusCode, voucher.body).toBe(201);
    expect(voucher.json().voucher.emailed).toBe(true);
    const mail = mailer.last(buyer.user.email)!;
    expect(mail.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const link = /https?:\/\/\S+\/v1\/unsubscribe\/(v2\.organisation_offers\.\S+)/.exec(mail.text)?.[1];
    expect(link).toBeTruthy();
    // The link withdraws the consent; the next voucher goes to My learning only.
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: `/v1/unsubscribe/${link}`,
          payload: "List-Unsubscribe=One-Click",
          headers: { "content-type": "application/x-www-form-urlencoded" },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await call(owner, "POST", "/v1/admin/vouchers", { userId: buyer.user.id, percentOff: 15 })).json().voucher
        .emailed,
    ).toBe(false);
    // Service emails (the invitations, the vouchers' admin side) have no such header.
    expect(mailer.sent.filter((m) => m.to === owner.user.email.toLowerCase()).every((m) => !m.headers)).toBe(true);
  });

  it("ends only the consent the email went out under: a consent given again stays (ADR 0354)", async () => {
    const { learner } = await subscribed();
    const unsubscribe = (token: string) => ctx.app.inject({ method: "GET", url: `/v1/unsubscribe/${token}` });
    const agree = () =>
      call(learner, "PUT", "/v1/me/consents/course_recommendations", {
        given: true,
        version: CONSENT_TEXTS.course_recommendations.version,
        membershipId: learner.user.id,
      });
    const old = await tokenNow(learner.user.id, "course_recommendations");
    expect((await unsubscribe(old)).statusCode).toBe(200);
    expect(await consentOf(learner.user.id, "course_recommendations")).toMatchObject({
      withdrawnVia: "unsubscribe_link",
    });
    // Agreed again: the old email's link (forwarded, say) answers the same, and changes nothing.
    expect((await agree()).statusCode).toBe(200);
    expect((await unsubscribe(old)).statusCode).toBe(200);
    expect(await consentOf(learner.user.id, "course_recommendations")).toMatchObject({ withdrawnAt: null });
    expect((await call(learner, "GET", "/v1/companion/memory")).json().notifyEmail).toBe(true);
    // The same after withdrawing in the portal and agreeing again.
    const second = await tokenNow(learner.user.id, "course_recommendations");
    expect(
      (
        await call(learner, "PUT", "/v1/me/consents/course_recommendations", {
          given: false,
          membershipId: learner.user.id,
        })
      ).statusCode,
    ).toBe(200);
    expect((await agree()).statusCode).toBe(200);
    expect((await unsubscribe(second)).statusCode).toBe(200);
    expect(await consentOf(learner.user.id, "course_recommendations")).toMatchObject({ withdrawnAt: null });
    // The current email's link ends it.
    expect((await unsubscribe(await tokenNow(learner.user.id, "course_recommendations"))).statusCode).toBe(200);
    expect(await consentOf(learner.user.id, "course_recommendations")).toMatchObject({
      withdrawnVia: "unsubscribe_link",
    });
  });

  it("keeps a renewal to newer wording the same consent, and old-format links for consents from before them only", async () => {
    const { learner } = await subscribed();
    const unsubscribe = (token: string) => ctx.app.inject({ method: "GET", url: `/v1/unsubscribe/${token}` });
    // Renewed to newer words: the old record ends 'replaced', the link of an email sent before still works.
    const before = await tokenNow(learner.user.id, "course_recommendations");
    await sql()`update person_consents set withdrawn_at = now(), withdrawn_via = 'replaced' where user_id = ${learner.user.id} and kind = 'course_recommendations' and withdrawn_at is null`;
    await sql()`insert into person_consents (tenant_id, user_id, kind, text_version, text_hash, given_via)
      select tenant_id, user_id, kind, text_version, text_hash, given_via from person_consents where user_id = ${learner.user.id} and kind = 'course_recommendations' order by given_at desc limit 1`;
    expect((await unsubscribe(before)).statusCode).toBe(200);
    expect(await consentOf(learner.user.id, "course_recommendations")).toMatchObject({
      withdrawnVia: "unsubscribe_link",
    });

    // A link of the old format: given after the new links began, the consent stays.
    const v1 = unsubscribeTokenV1(ctx.config.keys.unsubscribe, learner.user.id, "course_recommendations");
    expect(
      (
        await call(learner, "PUT", "/v1/me/consents/course_recommendations", {
          given: true,
          version: CONSENT_TEXTS.course_recommendations.version,
          membershipId: learner.user.id,
        })
      ).statusCode,
    ).toBe(200);
    expect((await unsubscribe(v1)).statusCode).toBe(200);
    expect(await consentOf(learner.user.id, "course_recommendations")).toMatchObject({ withdrawnAt: null });
    // In force since before: the old email's link still ends it.
    await sql()`update person_consents set given_at = now() - interval '400 days' where user_id = ${learner.user.id} and kind = 'course_recommendations' and withdrawn_at is null`;
    await sql()`update platform_settings set value = to_jsonb(now()) where key = 'unsubscribeLinksPerConsentSince'`;
    expect((await unsubscribe(v1)).statusCode).toBe(200);
    expect(await consentOf(learner.user.id, "course_recommendations")).toMatchObject({
      withdrawnVia: "unsubscribe_link",
    });
  });
});
