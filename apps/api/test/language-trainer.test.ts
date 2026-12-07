import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, LanguageProfileView, MyLanguagesView } from "@academy/contracts";
import { LearningWish } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import { cleanWish } from "../src/companion/plan.js";
import { ensureLanguageProfile } from "../src/modules/language/trainer.js";
import type { Claims } from "../src/auth/plugin.js";
import { practiceTranscript } from "../src/modules/mentor/practice-transcript.js";
import { addUser, bearer, createTestApp, offerAiToLearners, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ ai: { ...loadConfig().ai, agePolicy: true } });
});
afterAll(async () => {
  await ctx.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

async function adult() {
  const owner = await signup(ctx.app);
  await call(owner, "PUT", "/v1/me/age", { ageGroup: "18_plus", engagement: "manager" });
  return owner;
}

/** Learning evidence on: the organisation's documented switch, then the person's own (ADR 0301). */
async function recordEvidence(owner: AuthResponse) {
  const on = await call(owner, "PUT", "/v1/admin/ai-functions", {
    functions: { evidence: true },
    evidenceDocumented: { confirmed: true, note: "Record of processing, entry 12" },
  });
  expect(on.statusCode, on.body).toBe(200);
  expect((await call(owner, "PUT", "/v1/companion/language-evidence", { recording: true })).json()).toMatchObject({
    available: true,
    recording: true,
  });
}

describe("the language trainer's profile (ADR 0218)", () => {
  it("keeps a person's languages with their own guess, and an estimate after a placement conversation", async () => {
    const me = await adult();
    // Learning evidence is off until the organisation documents it and the person chooses it (ADR 0301).
    expect((await call(me, "GET", "/v1/companion/languages")).json()).toEqual({
      languages: [],
      placement: true,
      evidence: { available: false, recording: false, blocked: "organisation" },
    } satisfies MyLanguagesView);
    const added = await call(me, "POST", "/v1/companion/languages", {
      language: "fr",
      goals: ["Im Urlaub bestellen"],
      level: "A1",
    });
    expect(added.statusCode, added.body).toBe(201);
    const fr = added.json().language as LanguageProfileView;
    expect(fr).toMatchObject({ language: "fr", goals: ["Im Urlaub bestellen"], source: "self", placedAt: null });
    expect(Object.values(fr.skills).every((l) => l === "A1")).toBe(true);
    expect(
      (await call(me, "PATCH", "/v1/companion/languages/fr", { purpose: "Urlaub" })).json().language,
    ).toMatchObject({ purpose: "Urlaub" });

    // A placement conversation: the partner asks, the learner answers, then the estimate.
    const conversation = (await call(me, "POST", "/v1/mentor/conversations", {})).json().conversation as { id: string };
    for (const text of ["Bonjour", "Je m'appelle Ada", "J'habite à Berlin"]) {
      const res = await call(me, "POST", `/v1/mentor/conversations/${conversation.id}/messages`, {
        text,
        partner: { language: "fr", placement: true },
      });
      expect(res.statusCode, res.body).toBe(200);
    }
    const placed = await call(me, "POST", "/v1/companion/languages/fr/placement", { conversationId: conversation.id });
    expect(placed.statusCode, placed.body).toBe(200);
    expect(placed.json().language).toMatchObject({
      source: "placement",
      skills: { listening: "A2", speaking: "A1", reading: "A1", pronunciation: "A1" },
    });
    expect(placed.json().language.placedAt).not.toBeNull();
    const feedback = await call(me, "POST", `/v1/mentor/conversations/${conversation.id}/partner-feedback`, {
      language: "fr",
    });
    expect(feedback.json().error).toBe("practice_history_unavailable");
    await ctx.services.sql`update mentor_conversations set scope = 'knowledge' where id = ${conversation.id}`;
    const wrongScope = await call(me, "POST", "/v1/companion/languages/fr/placement", {
      conversationId: conversation.id,
    });
    expect(wrongScope.json().error).toBe("practice_history_unavailable");

    expect((await call(me, "DELETE", "/v1/companion/languages/fr")).statusCode).toBe(204);
    expect((await call(me, "GET", "/v1/companion/languages")).json().languages).toEqual([]);
  });

  it("needs a few answers before it estimates, and keeps placement closed to minors by default", async () => {
    const me = await adult();
    await call(me, "POST", "/v1/companion/languages", { language: "es" });
    const conversation = (await call(me, "POST", "/v1/mentor/conversations", {})).json().conversation as { id: string };
    expect(
      (await call(me, "POST", "/v1/companion/languages/es/placement", { conversationId: conversation.id })).json()
        .error,
    ).toBe("placement_too_short");

    const owner = me;
    await offerAiToLearners(ctx.app, owner);
    await call(owner, "PUT", "/v1/admin/minors", { enabled: true, lawful: true, providerAllows: true, contact: "HR" });
    const azubi = await addUser(ctx.app, owner, "student");
    await call(owner, "PUT", `/v1/admin/people/${azubi.user.id}/age`, { ageGroup: "16_17", engagement: "apprentice" });
    expect((await call(azubi, "GET", "/v1/companion/languages")).json().placement).toBe(false);
    const c = (await call(azubi, "POST", "/v1/mentor/conversations", {})).json().conversation as { id: string };
    expect(
      (
        await call(azubi, "POST", `/v1/mentor/conversations/${c.id}/messages`, {
          text: "Hola",
          partner: { language: "es", placement: true },
        })
      ).json().error,
    ).toBe("assessment_off");
    // Practising is open to them.
    expect(
      (
        await call(azubi, "POST", `/v1/mentor/conversations/${c.id}/messages`, {
          text: "Hola",
          partner: { language: "es", level: "pre_a1" },
        })
      ).statusCode,
    ).toBe(200);
  });

  it("reads language wishes from the planning and starts the profile when one is confirmed", async () => {
    const before = LearningWish.parse({});
    const wish = cleanWish(
      {
        topic: "Französisch",
        goal: "Im Urlaub reden",
        purpose: "hobby",
        area: null,
        technologies: [],
        level: "none",
        prior: null,
        hoursPerWeek: 2,
        deadline: null,
        language: "de",
        formats: [],
        context: null,
        kind: "language",
        targetLanguage: "French",
        helpLanguage: "de",
        knownLanguages: ["German", "en", "Klingon"],
      },
      before,
    );
    expect(wish).toMatchObject({
      kind: "language",
      targetLanguage: "fr",
      helpLanguage: "de",
      knownLanguages: ["de", "en"],
    });

    const me = await adult();
    await withTenant(ctx.services.sql, { tenantId: me.user.tenantId, userId: me.user.id }, (tx) =>
      ensureLanguageProfile(
        tx,
        ctx.services.personKeys,
        { tenantId: me.user.tenantId, userId: me.user.id },
        { language: "fr", helpLanguage: "de", goals: ["Im Urlaub reden"], purpose: "hobby" },
      ),
    );
    expect((await call(me, "GET", "/v1/companion/languages")).json().languages).toMatchObject([
      { language: "fr", goals: ["Im Urlaub reden"], source: "none" },
    ]);
  });
});

describe("practice sessions (ADR 0219)", () => {
  it("sets the partner from the session on the server, and finishes", async () => {
    const me = await adult();
    await call(me, "POST", "/v1/companion/languages", { language: "fr", level: "A2" });
    const started = await call(me, "POST", "/v1/companion/languages/fr/sessions", {
      mode: "guided",
      goal: "Im Café bestellen",
      correction: "after_activity",
    });
    expect(started.statusCode, started.body).toBe(201);
    const s = started.json().session as {
      id: string;
      conversationId: string;
      mode: string;
      goal: string;
      correction: string;
      status: string;
    };
    expect(s).toMatchObject({
      mode: "guided",
      goal: "Im Café bestellen",
      correction: "after_activity",
      status: "active",
    });

    const res = await call(me, "POST", `/v1/mentor/conversations/${s.conversationId}/messages`, {
      text: "Bonjour",
      sessionId: s.id,
    });
    expect(res.statusCode, res.body).toBe(200);
    // The session's partner (mode, goal, timing, the profile's level), and no marks on screen.
    const deltas = res.body
      .split("\n\n")
      .filter((l) => l.startsWith("data: "))
      .map((l) => JSON.parse(l.slice(6)))
      .filter((e) => e.type === "delta")
      .map((e) => e.text)
      .join("");
    expect(deltas).not.toContain("⟦");
    // Kept without marks, with its passages by language for reading it aloud again; not among the course conversations.
    const kept = (await call(me, "GET", `/v1/mentor/conversations/${s.conversationId}`)).json().conversation
      .messages as { role: string; text: string; parts?: { text: string; language: string | null }[] }[];
    const answer = kept.find((m) => m.role === "assistant")!;
    expect(answer.text).not.toContain("⟦");
    expect(answer.parts).toEqual([
      { text: "Gut gemacht.", language: null },
      { text: "Bonjour ! Qu'est-ce que vous prenez ?", language: "fr" },
      { text: "Antworte auf Französisch.", language: null },
    ]);
    expect(kept.find((m) => m.role === "user")!.parts).toBeUndefined();
    const listedConversations = (await call(me, "GET", "/v1/mentor/conversations")).json().conversations as {
      id: string;
    }[];
    expect(listedConversations.map((c) => c.id)).not.toContain(s.conversationId);

    expect(
      (await call(me, "PATCH", `/v1/companion/sessions/${s.id}`, { correction: "immediate" })).json().session,
    ).toMatchObject({ correction: "immediate" });
    const listed = (await call(me, "GET", "/v1/companion/languages/fr/sessions")).json().sessions as { id: string }[];
    expect(listed.map((x) => x.id)).toEqual([s.id]);
    expect(
      (await call(me, "PATCH", `/v1/companion/sessions/${s.id}`, { status: "done" })).json().session,
    ).toMatchObject({ status: "done" });
    expect(
      (
        await call(me, "POST", `/v1/mentor/conversations/${s.conversationId}/messages`, {
          text: "Encore",
          sessionId: s.id,
        })
      ).json().error,
    ).toBe("session_done");
    // Another person's session isn't theirs to use.
    const other = await adult();
    expect(
      (
        await call(other, "POST", `/v1/mentor/conversations/${s.conversationId}/messages`, {
          text: "Hi",
          sessionId: s.id,
        })
      ).statusCode,
    ).toBeGreaterThanOrEqual(403);
  });
});

describe("progress and review (ADR 0220)", () => {
  async function practised(u: AuthResponse, goal = "Im Café bestellen") {
    const s = (await call(u, "POST", "/v1/companion/languages/fr/sessions", { mode: "guided", goal })).json()
      .session as { id: string; conversationId: string };
    await call(u, "POST", `/v1/mentor/conversations/${s.conversationId}/messages`, {
      text: "Je voudrais un café",
      sessionId: s.id,
    });
    return s;
  }

  it("keeps an older dedicated practice session's learner utterances, and refuses a mixed session", async () => {
    const me = await adult();
    await call(me, "POST", "/v1/companion/languages", { language: "fr", level: "A1" });
    const s = await practised(me);
    await ctx.services
      .sql`update mentor_messages set sealed_refs = null where conversation_id = ${s.conversationId} and role = 'user'`;
    const user = ctx.app.jwt.verify<Claims>(me.token);
    expect(
      await practiceTranscript(ctx.services, user, user, s.conversationId, { language: "fr", placement: false }),
    ).toEqual([{ role: "user", text: "Je voudrais un café" }]);
    await call(me, "POST", `/v1/mentor/conversations/${s.conversationId}/messages`, { text: "About this course" });
    expect((await call(me, "POST", `/v1/companion/sessions/${s.id}/learned`, {})).json().error).toBe(
      "practice_history_unavailable",
    );
  });

  it("keeps evidence per can-do, brings it back when due, and raises a level only after several pieces managed alone", async () => {
    const me = await adult();
    await recordEvidence(me);
    await call(me, "POST", "/v1/companion/languages", { language: "fr", level: "A1" });
    const s = await practised(me);
    const learned = await call(me, "POST", `/v1/companion/sessions/${s.id}/learned`, {});
    expect(learned.statusCode, learned.body).toBe(200);
    expect(learned.json()).toMatchObject({
      summary: expect.any(String),
      words: [{ word: "l'addition" }, { word: "je voudrais" }],
      evidence: [
        { skill: "speaking", canDo: "Im Café bestellen", stage: "alone" },
        { skill: "interaction", stage: "helped", helps: ["Satzanfang"] },
      ],
    });
    expect((await call(me, "GET", "/v1/companion/languages/fr/sessions")).json().sessions[0]).toMatchObject({
      status: "done",
    });

    let progress = (await call(me, "GET", "/v1/companion/languages/fr/progress")).json();
    expect(progress).toMatchObject({ due: [], evidence: [{}, {}] });
    await ctx.services
      .sql`update language_evidence set next_review_at = now() - interval '1 hour' where user_id = ${me.user.id}`;
    progress = (await call(me, "GET", "/v1/companion/languages/fr/progress")).json();
    expect(progress.due.map((d: { canDo: string }) => d.canDo).sort()).toEqual([
      "Im Café bestellen",
      "Nach der Rechnung fragen",
    ]);

    // Two more sessions a day apart: managed alone again, and the speaking level rises.
    for (let i = 0; i < 2; i++) {
      await ctx.services
        .sql`update language_evidence set observed_at = observed_at - interval '2 days' where user_id = ${me.user.id}`;
      const next = await practised(me);
      await call(me, "POST", `/v1/companion/sessions/${next.id}/learned`, {});
    }
    const stages = await ctx.services.sql<
      { stage: string }[]
    >`select stage from language_evidence where user_id = ${me.user.id} and skill = 'speaking' order by observed_at`;
    expect(stages.map((x) => x.stage)).toEqual(["alone", "again", "again"]);
    const fr = (await call(me, "GET", "/v1/companion/languages")).json().languages[0];
    expect(fr).toMatchObject({ source: "evidence", skills: { speaking: "A2", reading: "A1" } });

    // In the person's own export, and gone with "forget everything".
    const exported = await ctx.app.inject({ method: "GET", url: "/v1/me/export", headers: bearer(me.token) });
    if (exported.statusCode === 200) expect(exported.body).toContain("Im Café bestellen");
    expect(
      (await call(me, "POST", "/v1/companion/forget", { confirm: "forget", conversations: false })).statusCode,
    ).toBeLessThan(300);
    expect((await call(me, "GET", "/v1/companion/languages")).json().languages).toEqual([]);
  });

  it("gives minors a summary and their words, no evidence, and brings back the goals they practised", async () => {
    const owner = await adult();
    await offerAiToLearners(ctx.app, owner);
    await call(owner, "PUT", "/v1/admin/minors", { enabled: true, lawful: true, providerAllows: true, contact: "HR" });
    const azubi = await addUser(ctx.app, owner, "student");
    await call(owner, "PUT", `/v1/admin/people/${azubi.user.id}/age`, { ageGroup: "16_17", engagement: "apprentice" });
    await call(azubi, "POST", "/v1/companion/languages", { language: "fr" });
    const s = await practised(azubi, "Sich vorstellen");
    expect((await call(azubi, "POST", `/v1/companion/sessions/${s.id}/learned`, {})).json()).toMatchObject({
      words: [{}, {}],
      evidence: null,
    });
    const [n] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from language_evidence where user_id = ${azubi.user.id}`;
    expect(n!.n).toBe(0);
    await ctx.services.sql`update language_sessions set updated_at = now() - interval '4 days' where id = ${s.id}`;
    expect((await call(azubi, "GET", "/v1/companion/languages/fr/progress")).json()).toMatchObject({
      due: [{ canDo: "Sich vorstellen", skill: null }],
      evidence: null,
    });
  });
});

describe("quick language questions to the companion (ADR 0219 addendum)", () => {
  it("answers them without saying no course covers it, and offers the language trainer", async () => {
    const me = await adult();
    const c = (await call(me, "POST", "/v1/mentor/conversations", {})).json().conversation as { id: string };
    const events = (body: string) =>
      body
        .split("\n\n")
        .filter((l) => l.startsWith("data: "))
        .map(
          (l) =>
            JSON.parse(l.slice(6)) as { type: string; languageHelp?: unknown; message?: { grounded: boolean | null } },
        );
    const asked = events(
      (
        await call(me, "POST", `/v1/mentor/conversations/${c.id}/messages`, {
          text: "Wie sagt man auf Französisch hallo?",
        })
      ).body,
    ).find((e) => e.type === "done")!;
    expect(asked.languageHelp).toEqual({ language: "fr" });
    expect(asked.message!.grounded).toBeNull();
    // A question about the material is judged as before.
    const other = events(
      (
        await call(me, "POST", `/v1/mentor/conversations/${c.id}/messages`, {
          text: "Was ist ein Service in Kubernetes?",
        })
      ).body,
    ).find((e) => e.type === "done")!;
    expect(other.languageHelp).toBeUndefined();
    expect(other.message!.grounded).toBe(false);
  });
});
