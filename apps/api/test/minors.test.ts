import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONSENT_TEXTS, type AuthResponse, type MentorStreamEvent, type OrgMinorsView } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { CheckedText } from "../src/policy/content-check.js";
import { blockFor, policyOf } from "../src/policy/learner.js";
import { purgeMinorConversations } from "../src/policy/retention.js";
import {
  addUser,
  bearer,
  createTestApp,
  offerAiToLearners,
  saveSettings,
  signup,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp({ ai: { ...loadConfig().ai, agePolicy: true } });
});
afterAll(async () => {
  await ctx.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

/** A company with an adult owner and an apprentice of 16. */
async function company() {
  const owner = await signup(ctx.app);
  await call(owner, "PUT", "/v1/me/age", { ageGroup: "18_plus", engagement: "manager" });
  await offerAiToLearners(ctx.app, owner);
  const azubi = await addUser(ctx.app, owner, "student");
  await call(owner, "PUT", `/v1/admin/people/${azubi.user.id}/age`, { ageGroup: "16_17", engagement: "apprentice" });
  return { owner, azubi };
}

async function ask(u: AuthResponse, text = "Was ist ein Pod?") {
  const conversation = (await call(u, "POST", "/v1/mentor/conversations", {})).json().conversation as { id: string };
  const res = await call(u, "POST", `/v1/mentor/conversations/${conversation.id}/messages`, { text });
  return {
    res,
    conversation,
    events: res.body
      .split("\n\n")
      .filter((l) => l.startsWith("data: "))
      .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent),
  };
}

describe("minors in training (ADR 0217)", () => {
  it("opens the AI to minors only with the organisation's confirmations, and closes it again", async () => {
    const { owner, azubi } = await company();
    expect((await ask(azubi)).res.json().error).toBe("minor_not_enabled");
    expect((await call(owner, "PUT", "/v1/admin/minors", { enabled: true, lawful: true })).json().error).toBe(
      "minors_confirmations",
    );
    const on = await call(owner, "PUT", "/v1/admin/minors", {
      enabled: true,
      lawful: true,
      providerAllows: true,
      contact: "Frau Ausbilderin, ausbildung@example.test",
    });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json() as OrgMinorsView).toMatchObject({
      enabled: true,
      contact: "Frau Ausbilderin, ausbildung@example.test",
      minors: 1,
      assessment: { enabled: false, allowedByPlatform: true },
    });

    // The companion answers, with the minor's rules and the contact person in the turn, each sentence checked.
    const { res, events } = await ask(azubi);
    expect(res.statusCode, res.body).toBe(200);
    expect(events.some((e) => e.type === "done")).toBe(true);
    const [checks] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from ai_usage where user_id = ${azubi.user.id} and feature = 'content_check'`;
    expect(checks!.n).toBeGreaterThan(0);

    // Closing it closes the AI again, and placement and evidence with it.
    expect((await call(owner, "PUT", "/v1/admin/minors", { enabled: false })).json()).toMatchObject({
      enabled: false,
      assessment: { enabled: false },
    });
    expect((await ask(azubi)).res.json().error).toBe("minor_not_enabled");
  });

  it("keeps speech-to-speech and the AI tools not made for minors closed, and recordings off unless they choose", async () => {
    const { owner, azubi } = await company();
    await call(owner, "PUT", "/v1/admin/minors", { enabled: true, lawful: true, providerAllows: true, contact: "HR" });
    const { conversation } = await ask(azubi);
    // Refused as such (ADR 0235), before any provider is looked for.
    const live = await call(azubi, "POST", `/v1/mentor/conversations/${conversation.id}/voice-agent`, {});
    expect([live.statusCode, live.json().error]).toEqual([403, "agent_not_for_minors"]);
    // The live tutor and the presenter (HeyGen LiveAvatar) too, before the course or deck is looked at (DPIA).
    const nowhere = "00000000-0000-4000-8000-000000000000";
    for (const url of [
      `/v1/courses/${nowhere}/live-tutor/sessions`,
      `/v1/presentations/${nowhere}/presenter/sessions`,
    ]) {
      const res = await call(azubi, "POST", url, {});
      expect([res.statusCode, res.json().error], url).toEqual([403, "agent_not_for_minors"]);
    }
    expect((await call(azubi, "GET", "/v1/me/dictation")).json().agent).toBe(false);
    // Recordings are kept only with consent, for adults too (ADR 0293).
    expect((await call(azubi, "GET", "/v1/me/recordings/settings")).json().keep).toBe(false);
    expect((await call(owner, "GET", "/v1/me/recordings/settings")).json().keep).toBe(false);
    // Their own choice counts.
    await call(azubi, "PUT", "/v1/me/recordings/settings", {
      keep: true,
      version: CONSENT_TEXTS.keep_recordings.version,
    });
    expect((await call(azubi, "GET", "/v1/me/recordings/settings")).json().keep).toBe(true);
  });

  it("turns placement and evidence on only after the organisation checked them, and the platform can lock them", async () => {
    const { owner } = await company();
    expect(
      (await call(owner, "PUT", "/v1/admin/minors/assessment", { enabled: true, checked: true })).json().error,
    ).toBe("minors_off");
    await call(owner, "PUT", "/v1/admin/minors", { enabled: true, lawful: true, providerAllows: true, contact: "HR" });
    expect((await call(owner, "PUT", "/v1/admin/minors/assessment", { enabled: true })).json().error).toBe(
      "assessment_unchecked",
    );
    expect(
      (await call(owner, "PUT", "/v1/admin/minors/assessment", { enabled: true, checked: true })).json(),
    ).toMatchObject({ assessment: { enabled: true } });

    // The admin console turns the platform's switch off.
    try {
      await saveSettings(ctx.services.sql, { minorAssessment: false }, null);
      expect((await call(owner, "GET", "/v1/admin/minors")).json()).toMatchObject({
        assessment: { enabled: true, allowedByPlatform: false },
      });
    } finally {
      await saveSettings(ctx.services.sql, { minorAssessment: true }, null);
    }
  });

  it("decides each use: learning for minors, placement and evidence only with both switches", () => {
    const s = { accountId: "a", userId: null, scope: "business" as const, tenantId: "t" };
    const row = {
      selfGroup: null,
      orgGroup: "16_17" as const,
      engagement: "apprentice" as const,
      engagementSource: "organisation" as const,
    };
    const open = { enabled: true, contact: "HR", assessment: false, platformAllowsAssessment: true };
    const minor = policyOf(s, row, open);
    expect(minor).toMatchObject({
      minor: true,
      contact: "HR",
      contentCheck: true,
      allows: { realtime: false, placement: false, purchases: false },
      retention: { chatDays: 90 },
    });
    expect(blockFor(minor, "learning")).toBeNull();
    expect(blockFor(minor, "general")).toBe("not_for_minors");
    expect(blockFor(minor, "placement")).toBe("assessment_off");
    expect(blockFor(policyOf(s, row, { ...open, assessment: true }), "placement")).toBeNull();
    expect(blockFor(policyOf(s, row, { ...open, assessment: true, platformAllowsAssessment: false }), "evidence")).toBe(
      "assessment_off",
    );
    const adult = policyOf(s, { ...row, orgGroup: "18_plus" });
    expect(adult).toMatchObject({
      minor: false,
      contentCheck: false,
      allows: { realtime: true, placement: true },
      retention: { chatDays: null },
    });
    expect(blockFor(adult, "general")).toBeNull();
  });

  it("shows a sentence only once it passed, and stops at the first that doesn't", async () => {
    const shown: string[] = [];
    const guard = new CheckedText(
      async (s) => !s.includes("UNSAFE"),
      (t) => shown.push(t),
      "Dazu kann ich hier nichts sagen.",
    );
    for (const d of [
      "Ein Pod ist die kleinste Einheit. ",
      "Das ist UNSAFE und geht nicht. ",
      "Dieser Satz kommt nicht mehr.",
    ])
      guard.push(d);
    expect(await guard.end()).toBe("Ein Pod ist die kleinste Einheit. Dazu kann ich hier nichts sagen.");
    expect(shown).toEqual(["Ein Pod ist die kleinste Einheit.", " Dazu kann ich hier nichts sagen."]);
    // A check that fails closes too.
    const closed = new CheckedText(
      async () => {
        throw new Error("down");
      },
      () => {},
      "…",
    );
    closed.push("Irgendein Satz, der lang genug ist.");
    expect(await closed.end()).toBe("…");
  });

  it("removes minors' conversations after 90 quiet days, not adults'", async () => {
    const { owner, azubi } = await company();
    const old = new Date(Date.now() - 120 * 86_400_000);
    const make = async (u: AuthResponse) => {
      const { conversation } = await ask(u).catch(() => ({ conversation: null as unknown as { id: string } }));
      const c = conversation ?? (await call(u, "POST", "/v1/mentor/conversations", {})).json().conversation;
      await ctx.services.sql`update mentor_conversations set created_at = ${old} where id = ${c.id}`;
      await ctx.services.sql`update mentor_messages set created_at = ${old} where conversation_id = ${c.id}`;
      return c.id as string;
    };
    const minorConversation = await make(azubi);
    const adultConversation = await make(owner);
    await purgeMinorConversations(ctx.services.sql);
    const left = await ctx.services.sql<
      { id: string }[]
    >`select id from mentor_conversations where id in (${minorConversation}, ${adultConversation})`;
    expect(left.map((r) => r.id)).toEqual([adultConversation]);
  });
});
