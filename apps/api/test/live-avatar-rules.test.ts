import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, offerAiToLearners, signup, type TestContext } from "./helpers.js";

/**
 * The live tutor and the presenter (HeyGen LiveAvatar) keep the learner rules (DPIA):
 * closed while the person restricted AI processing, open again once they lift it.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const nowhere = "00000000-0000-4000-8000-000000000000";
const starts = [`/v1/courses/${nowhere}/live-tutor/sessions`, `/v1/presentations/${nowhere}/presenter/sessions`];

describe("live avatars and a restriction of AI processing", () => {
  it("are refused while the person restricted AI processing, and not otherwise", async () => {
    const owner = await signup(ctx.app);
    await offerAiToLearners(ctx.app, owner);
    const learner = await addUser(ctx.app, owner, "student");
    // Not restricted: the rules let the request through to the course (which doesn't exist here).
    for (const url of starts)
      expect((await call(learner, "POST", url, {})).json().error, url).not.toBe("processing_restricted");
    expect(
      (
        await call(learner, "PUT", "/v1/me/rights/restriction", {
          restricted: true,
          ground: "accuracy",
          purposes: ["ai"],
        })
      ).statusCode,
    ).toBe(200);
    for (const url of starts) {
      const res = await call(learner, "POST", url, {});
      expect(res.statusCode, url).toBe(403);
      expect(res.json().error, url).toBe("processing_restricted");
    }
    expect((await call(learner, "PUT", "/v1/me/rights/restriction", { restricted: false })).statusCode).toBe(200);
    for (const url of starts)
      expect((await call(learner, "POST", url, {})).json().error, url).not.toBe("processing_restricted");
  });
});
