import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });
const features = async (user: AuthResponse) => (await call(user, "GET", "/v1/me/features")).json();

describe("AI for students and mentees", () => {
  it("is off for them in a new organisation until an admin offers it; staff always have it", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const mentee = await addUser(ctx.app, owner, "mentee");
    const trainer = await addUser(ctx.app, owner, "trainer");
    const mentor = await addUser(ctx.app, owner, "mentor");

    expect(await features(student)).toEqual({
      aiCompanion: false,
      companionNotSetUp: false,
      companionOrgMissing: "notOffered",
      platformAi: true,
      practice: false,
      languageModel: true,
      knowledgeSources: false,
      companyKnowledge: false,
      askKnowledge: false,
      companionVoice: false,
      companionOrganisationAi: false,
      placement: true,
      languageFeedback: true,
      processingRestricted: false,
    });
    expect(await features(mentee)).toEqual({
      aiCompanion: false,
      companionNotSetUp: false,
      companionOrgMissing: "notOffered",
      platformAi: true,
      practice: false,
      languageModel: true,
      knowledgeSources: false,
      companyKnowledge: false,
      askKnowledge: false,
      companionVoice: false,
      companionOrganisationAi: false,
      placement: true,
      languageFeedback: true,
      processingRestricted: false,
    });
    expect(await features(trainer)).toEqual({
      aiCompanion: true,
      companionNotSetUp: false,
      companionOrgMissing: null,
      platformAi: true,
      practice: true,
      languageModel: true,
      knowledgeSources: false,
      companyKnowledge: false,
      askKnowledge: false,
      companionVoice: false,
      companionOrganisationAi: true,
      placement: true,
      languageFeedback: true,
      processingRestricted: false,
    });
    expect(await features(mentor)).toEqual({
      aiCompanion: true,
      companionNotSetUp: false,
      companionOrgMissing: null,
      platformAi: true,
      practice: true,
      languageModel: true,
      knowledgeSources: false,
      companyKnowledge: false,
      askKnowledge: false,
      companionVoice: false,
      companionOrganisationAi: true,
      placement: true,
      languageFeedback: true,
      processingRestricted: false,
    });

    const refused = await call(student, "POST", "/v1/mentor/conversations", {});
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("ai_not_enabled");
    expect((await call(student, "GET", "/v1/mentor/conversations")).statusCode).toBe(403);
    expect((await call(trainer, "POST", "/v1/mentor/conversations", {})).statusCode).toBe(201);
    // The organisation's veto applies to practice questions too (they run on its own model).
    const practice = await call(student, "POST", "/v1/mentor/practice", {
      courseId: "00000000-0000-4000-8000-000000000000",
      count: 1,
    });
    expect(practice.statusCode).toBe(403);
    expect(practice.json().error).toBe("ai_not_enabled");

    // Only admins decide.
    expect((await call(trainer, "PUT", "/v1/admin/ai-for-learners", { enabled: true })).statusCode).toBe(403);
    expect((await call(owner, "GET", "/v1/admin/ai-for-learners")).json()).toEqual({ enabled: false });
    expect((await call(owner, "PUT", "/v1/admin/ai-for-learners", { enabled: true })).json()).toEqual({
      enabled: true,
    });

    expect(await features(student)).toEqual({
      aiCompanion: true,
      companionNotSetUp: false,
      companionOrgMissing: null,
      platformAi: true,
      practice: true,
      languageModel: true,
      knowledgeSources: false,
      companyKnowledge: false,
      askKnowledge: false,
      companionVoice: false,
      companionOrganisationAi: true,
      placement: true,
      languageFeedback: true,
      processingRestricted: false,
    });
    expect((await call(student, "POST", "/v1/mentor/conversations", {})).statusCode).toBe(201);

    // Another organisation is not affected.
    const other = await signup(ctx.app);
    const theirs = await addUser(ctx.app, other, "student");
    expect(await features(theirs)).toEqual({
      aiCompanion: false,
      companionNotSetUp: false,
      companionOrgMissing: "notOffered",
      platformAi: true,
      practice: false,
      languageModel: true,
      knowledgeSources: false,
      companyKnowledge: false,
      askKnowledge: false,
      companionVoice: false,
      companionOrganisationAi: false,
      placement: true,
      languageFeedback: true,
      processingRestricted: false,
    });
  });
});
