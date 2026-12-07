import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import {
  CONSENT_TEXTS,
  RESTRICTION_PURPOSES,
  type AuthResponse,
  type CoursePath,
  type MyRightsView,
  type PersonView,
} from "@academy/contracts";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  offerAiToLearners,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { recordEvidence } from "../src/adaptive/mastery.js";
import { blockFor, policyOf } from "../src/policy/learner.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

type Who = AuthResponse | string;
const tokenOf = (u: Who) => (typeof u === "string" ? u : u.token);
const call = (u: Who, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(tokenOf(u)), ...(payload ? { payload } : {}) });
const rights = async (u: Who) => (await call(u, "GET", "/v1/me/rights")).json() as MyRightsView;

/** An organisation with an adult learner, a second learner and a published course with a quiz on one skill. */
async function school() {
  const owner = await signup(ctx.app);
  await offerAiToLearners(ctx.app, owner);
  const learner = await addUser(ctx.app, owner, "student");
  const other = await addUser(ctx.app, owner, "student");
  const course = (await call(owner, "POST", "/v1/courses", { title: "Erste Hilfe", summary: "Basics" })).json().course;
  const module = (await call(owner, "POST", `/v1/courses/${course.id}/modules`, { title: "Alles" })).json().module;
  const add = async (payload: object) =>
    (await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, payload)).json().learningObject;
  const reading = await add({ type: "reading", title: "Lesen", skillTags: ["aid.basics"], content: { body: "Text" } });
  const quiz = await add({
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
  });
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  return { owner, learner, other, course, reading, quiz };
}

const evidence = (tenantId: string, userId: string) =>
  withTenant(ctx.services.sql, { tenantId }, (tx) =>
    recordEvidence(tx, { tenantId, userId, skillKeys: ["aid.basics"], correct: true, source: "quiz" }),
  );

async function askCompanion(u: AuthResponse) {
  const res = await call(u, "POST", "/v1/mentor/conversations", {});
  return res;
}

describe("restriction of processing (Art. 18 GDPR, ADR 0293)", () => {
  it("stops the AI, evaluations and profiling for the person only, until they lift it", async () => {
    const { owner, learner, other, course } = await school();
    const tenantId = owner.user.tenantId;
    expect((await askCompanion(learner)).statusCode).toBe(201);

    // A reason under Art. 18(1) is needed.
    expect((await call(learner, "PUT", "/v1/me/rights/restriction", { restricted: true })).statusCode).toBe(400);
    const set = await call(learner, "PUT", "/v1/me/rights/restriction", { restricted: true, ground: "accuracy" });
    expect(set.statusCode, set.body).toBe(200);
    // Without a choice it covers every purpose; the organisation reviews it.
    expect((set.json() as MyRightsView).restriction).toMatchObject({
      ground: "accuracy",
      purposes: [...RESTRICTION_PURPOSES],
      reviewers: [expect.stringContaining("Org ")],
      exceptions: [],
      lifts: [],
    });

    // The AI on the person's data is closed: the companion, and the personal uses in the policy.
    const refused = await askCompanion(learner);
    expect([refused.statusCode, refused.json().error]).toEqual([403, "processing_restricted"]);
    const restricted = policyOf(
      { accountId: null, userId: learner.user.id, scope: "business", tenantId },
      { selfGroup: "18_plus", orgGroup: null, engagement: "employee", engagementSource: "self" },
      undefined,
      undefined,
      [...RESTRICTION_PURPOSES],
    );
    // Dictation and reading aloud send what the person says or writes to an AI too (ADR 0297).
    for (const use of ["learning", "feedback", "placement", "evidence", "assist"] as const)
      expect(blockFor(restricted, use)).toBe("processing_restricted");
    // The staff's content tools work on course material.
    expect(blockFor(restricted, "general")).toBeNull();
    expect((await call(learner, "GET", "/v1/me/features")).json()).toMatchObject({
      processingRestricted: true,
      aiCompanion: false,
      practice: false,
    });

    // No estimate, no adaptive path, no watching recorded; the other learner's work is evaluated as before.
    expect(await evidence(tenantId, learner.user.id)).toEqual([]);
    expect((await evidence(tenantId, other.user.id)).length).toBe(1);
    const path = (await call(learner, "GET", `/v1/courses/${course.id}/path`)).json().path as CoursePath;
    expect(path.mastery).toEqual([]);
    expect(path.items.every((i) => i.reason === "next")).toBe(true);
    const [count] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from mastery where user_id = ${learner.user.id}`;
    expect(count?.n).toBe(0);

    // The organisation's administrators see the state; they can't change it.
    const people = (await call(owner, "GET", "/v1/users")).json().users as PersonView[];
    expect(people.find((p) => p.id === learner.user.id)?.rights).toEqual({
      restricted: true,
      profilingObjected: true,
      restrictionRequested: true,
    });
    expect(people.find((p) => p.id === other.user.id)?.rights).toEqual({
      restricted: false,
      profilingObjected: false,
      restrictionRequested: false,
    });
    expect((await call(other, "GET", "/v1/me/rights")).json().restriction).toBeNull();

    // Lifted: everything works again.
    expect(
      (await call(learner, "PUT", "/v1/me/rights/restriction", { restricted: false })).json().restriction,
    ).toBeNull();
    expect((await askCompanion(learner)).statusCode).toBe(201);
    expect((await evidence(tenantId, learner.user.id)).length).toBe(1);
  });

  it("is the person's own act: an access token can't set it, nor a consent", async () => {
    const { learner } = await school();
    const secret = (await call(learner, "POST", "/v1/me/tokens", { name: "Agent" })).json().secret as string;
    // Access tokens don't reach the account's own routes at all; the route refuses them as well.
    expect([401, 403]).toContain(
      (await call(secret, "PUT", "/v1/me/rights/restriction", { restricted: true, ground: "objection" })).statusCode,
    );
    expect([401, 403]).toContain((await call(secret, "PUT", "/v1/me/rights/profiling", { objected: true })).statusCode);
    expect([401, 403]).toContain(
      (
        await call(secret, "PUT", "/v1/me/consents/keep_recordings", {
          given: true,
          version: CONSENT_TEXTS.keep_recordings.version,
        })
      ).statusCode,
    );
    expect([401, 403]).toContain(
      (
        await call(secret, "PUT", "/v1/me/recordings/settings", {
          keep: true,
          version: CONSENT_TEXTS.keep_recordings.version,
        })
      ).statusCode,
    );
    // Through the assistant's tool a public photo can be switched off, never on.
    const tool = (args: object) =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/mcp",
        headers: { ...bearer(secret), accept: "application/json, text/event-stream" },
        payload: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "update_my_public_profile", arguments: args },
        },
      });
    const on = await tool({ avatarPublic: true, avatarPublicVersion: CONSENT_TEXTS.photo_public.version });
    expect(on.body).toContain("consent_needs_person");
    expect((await call(learner, "GET", "/v1/me/public-profile")).json().publicProfile.avatarPublic).toBe(false);
    expect((await rights(learner)).restriction).toBeNull();
  });

  it("tells the organisation and its automations, and shows the person whom", async () => {
    const { owner, learner } = await school();
    const hook = await call(owner, "POST", "/v1/admin/webhooks", {
      url: "http://127.0.0.1:9/hook",
      events: ["person.restricted", "person.restriction_lifted"],
    });
    expect(hook.statusCode, hook.body).toBe(201);
    await call(learner, "PUT", "/v1/me/rights/restriction", { restricted: true, ground: "objection" });

    const tickets = (await call(owner, "GET", "/v1/tickets?scope=organisation")).json().tickets as {
      id: string;
      category: string;
      subject: string;
    }[];
    expect(tickets.filter((t) => t.category === "privacy").map((t) => t.subject)).toEqual([
      "Data protection: a person restricted the processing of their data",
    ]);
    const [delivery] = await ctx.services.sql<{ type: string; personId: string }[]>`
      select event_type as type, payload->'data'->>'personId' as person_id from webhook_deliveries where tenant_id = ${owner.user.tenantId} and event_type like 'person.restrict%'`;
    expect(delivery).toEqual({ type: "person.restricted", personId: learner.user.id });

    const mine = await rights(learner);
    expect(mine.notices).toEqual([
      expect.objectContaining({ change: "restricted", organisation: expect.stringContaining("Org ") }),
    ]);
    expect(mine.recipients).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "organisation", notified: "notice", detail: "member" }),
        expect.objectContaining({ kind: "automation", notified: "event", detail: "1" }),
      ]),
    );
    // The organisation's audit log has it, as the person's own act.
    const [logged] = await ctx.services.sql<
      { actorId: string }[]
    >`select actor_id from audit_log where tenant_id = ${owner.user.tenantId} and action = 'person.restricted'`;
    expect(logged?.actorId).toBe(learner.user.id);
  });

  it("tells the organisations a platform learner corrected their name or deleted their account", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const learner = await catalogLearner(ctx, owner.slug, { name: "Lea Alt" });
    expect((await call(learner, "PATCH", "/v1/me", { firstName: "Lea", lastName: "Neu" })).statusCode).toBe(200);
    const after = (await call(owner, "GET", "/v1/tickets?scope=organisation")).json().tickets as {
      category: string;
      subject: string;
    }[];
    expect(after.filter((t) => t.category === "privacy").map((t) => t.subject)).toEqual([
      "Data protection: a learner corrected their data",
    ]);

    const deleted = await call(learner, "DELETE", "/v1/me/account", {
      confirm: "delete",
      password: "Learning pass phrase 7!",
    });
    expect(deleted.statusCode, deleted.body).toBe(202);
    await ctx.app.finishAccountDeletions(new Date(Date.now() + 49 * 60 * 60_000));
    const [notice] = await ctx.services.sql<{ change: string; accountId: string | null }[]>`
      select change, account_id from person_rights_notices where tenant_id = ${owner.user.tenantId} and change = 'erased'`;
    expect(notice).toEqual({ change: "erased", accountId: null });
    const tickets = (await call(owner, "GET", "/v1/tickets?scope=organisation")).json().tickets as {
      category: string;
      subject: string;
    }[];
    expect(tickets.filter((t) => t.category === "privacy").length).toBe(2);
  });
});

describe("objection to profiling (Art. 21 GDPR, ADR 0293)", () => {
  it("drops the estimate, the adaptive path and the analytics about the person, nothing else", async () => {
    const { owner, learner, other, course, quiz } = await school();
    const tenantId = owner.user.tenantId;
    // Both answer the quiz; then one objects.
    for (const u of [learner, other]) {
      const r = await call(u, "POST", `/v1/learning-objects/${quiz.id}/attempts`, { answers: { q1: ["a"] } });
      expect(r.statusCode, r.body).toBeLessThan(300);
    }
    const objected = await call(learner, "PUT", "/v1/me/rights/profiling", { objected: true });
    expect((objected.json() as MyRightsView).profilingObjected).not.toBeNull();

    expect(await evidence(tenantId, learner.user.id)).toEqual([]);
    expect((await evidence(tenantId, other.user.id)).length).toBe(1);
    expect(((await call(learner, "GET", `/v1/courses/${course.id}/path`)).json().path as CoursePath).mastery).toEqual(
      [],
    );
    // The teachers' course analytics leave the person out entirely.
    const analytics = (await call(owner, "GET", `/v1/analytics/courses/${course.id}`)).json().analytics as {
      learners: number;
      atRisk: { userId: string }[];
    };
    expect(analytics.learners).toBe(1);
    expect(analytics.atRisk.some((r) => r.userId === learner.user.id)).toBe(false);
    // The AI keeps working for them (only restriction closes it).
    expect((await askCompanion(learner)).statusCode).toBe(201);

    await call(learner, "PUT", "/v1/me/rights/profiling", { objected: false });
    expect((await evidence(tenantId, learner.user.id)).length).toBe(1);
  });
});

describe("consents (Art. 7 GDPR, ADR 0293)", () => {
  it("keeps a record of the text and its version, and withdrawing is as easy as giving", async () => {
    const { learner } = await school();
    const before = await rights(learner);
    expect(before.consents.find((c) => c.kind === "keep_recordings")).toMatchObject({
      given: false,
      currentVersion: CONSENT_TEXTS.keep_recordings.version,
    });

    // Given only to the text's current version.
    expect(
      (await call(learner, "PUT", "/v1/me/consents/keep_recordings", { given: true, version: "1999-01-01" })).json()
        .error,
    ).toBe("consent_text_changed");
    const given = (
      await call(learner, "PUT", "/v1/me/consents/keep_recordings", {
        given: true,
        version: CONSENT_TEXTS.keep_recordings.version,
        locale: "de",
      })
    ).json() as MyRightsView;
    expect(given.consents.find((c) => c.kind === "keep_recordings")).toMatchObject({
      given: true,
      version: CONSENT_TEXTS.keep_recordings.version,
    });
    expect((await call(learner, "GET", "/v1/me/recordings/settings")).json().keep).toBe(true);
    const [row] = await ctx.services.sql<{ textHash: string; locale: string; givenVia: string }[]>`
      select text_hash, locale, given_via from person_consents where user_id = ${learner.user.id} and kind = 'keep_recordings'`;
    expect(row).toEqual({
      textHash: createHash("sha256").update(CONSENT_TEXTS.keep_recordings.text).digest("hex"),
      locale: "de",
      givenVia: "account",
    });

    // Withdrawn in the same place; the record stays as the proof.
    const withdrawn = (
      await call(learner, "PUT", "/v1/me/consents/keep_recordings", { given: false })
    ).json() as MyRightsView;
    expect(withdrawn.consents.find((c) => c.kind === "keep_recordings")?.given).toBe(false);
    expect(withdrawn.history).toEqual([
      expect.objectContaining({
        kind: "keep_recordings",
        version: CONSENT_TEXTS.keep_recordings.version,
        withdrawnAt: expect.any(String),
        withdrawnVia: "person",
      }),
    ]);
    expect((await call(learner, "GET", "/v1/me/recordings/settings")).json().keep).toBe(false);
  });

  it("records the public photo as a consent, and only someone else's membership is out of reach", async () => {
    const { owner, learner } = await school();
    expect((await call(owner, "PATCH", "/v1/me/public-profile", { avatarPublic: true })).json().error).toBe(
      "consent_text_changed",
    );
    expect(
      (
        await call(owner, "PATCH", "/v1/me/public-profile", {
          avatarPublic: true,
          avatarPublicVersion: CONSENT_TEXTS.photo_public.version,
        })
      ).json().publicProfile.avatarPublic,
    ).toBe(true);
    expect((await rights(owner)).consents.find((c) => c.kind === "photo_public")).toMatchObject({ given: true });
    // A trainer listing is offered to those who teach only.
    expect((await rights(learner)).consents.some((c) => c.kind === "trainer_listing")).toBe(false);
    const foreign = await call(learner, "PUT", "/v1/me/consents/photo_public", {
      given: false,
      membershipId: owner.user.id,
    });
    expect(foreign.statusCode).toBe(404);
    expect(
      (await call(owner, "PATCH", "/v1/me/public-profile", { avatarPublic: false })).json().publicProfile.avatarPublic,
    ).toBe(false);
    expect((await rights(owner)).consents.find((c) => c.kind === "photo_public")?.given).toBe(false);
  });
});
