import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, MyFeatures, OrgAiFunctionsView } from "@academy/contracts";
import type { Claims } from "../src/auth/plugin.js";
import { loadConfig } from "../src/config.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ ai: { ...loadConfig().ai, agePolicy: true } });
}, 120_000);
afterAll(async () => {
  await ctx.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

async function adult() {
  const owner = await signup(ctx.app);
  await call(owner, "PUT", "/v1/me/age", { ageGroup: "18_plus", engagement: "manager" });
  return owner;
}

/** Learning evidence is off until the organisation documents it (ADR 0301). */
const DEFAULTS: OrgAiFunctionsView = {
  functions: { placement: true, evidence: false, language_feedback: true },
  evidenceDocumentation: null,
};
const DOCUMENTED = { confirmed: true, note: "Record of processing, entry 12" } as const;

/** A placement conversation of three answers, ready to be estimated. */
async function placementConversation(u: AuthResponse, language = "fr") {
  await call(u, "POST", "/v1/companion/languages", { language });
  const conversation = (await call(u, "POST", "/v1/mentor/conversations", {})).json().conversation as { id: string };
  for (const text of ["Bonjour", "Je m'appelle Ada", "J'habite à Berlin"]) {
    const res = await call(u, "POST", `/v1/mentor/conversations/${conversation.id}/messages`, {
      text,
      partner: { language, placement: true },
    });
    expect(res.statusCode, res.body).toBe(200);
  }
  return conversation.id;
}

describe("AI functions switched per organisation (ADR 0291)", () => {
  it("are on by default but for learning evidence, and only the organisation's administrators switch them, in a session of their own", async () => {
    const owner = await adult();
    expect((await call(owner, "GET", "/v1/admin/ai-functions")).json()).toEqual(DEFAULTS);

    const student = await addUser(ctx.app, owner, "student");
    expect((await call(student, "GET", "/v1/admin/ai-functions")).statusCode).toBe(403);
    expect((await call(student, "PUT", "/v1/admin/ai-functions", { functions: { placement: false } })).statusCode).toBe(
      403,
    );
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await call(trainer, "PUT", "/v1/admin/ai-functions", { functions: { placement: false } })).statusCode).toBe(
      403,
    );

    // An access token (automation, an assistant) can't change it.
    const {
      iat: _iat,
      exp: _exp,
      ...claims
    } = ctx.app.jwt.decode(owner.token) as Claims & { iat?: number; exp?: number };
    const viaToken = ctx.app.jwt.sign({ ...claims, via: "access_token" }, { expiresIn: "5m" });
    const refused = await ctx.app.inject({
      method: "PUT",
      url: "/v1/admin/ai-functions",
      headers: bearer(viaToken),
      payload: { functions: { placement: false } },
    });
    expect(refused.statusCode).toBe(403);
    expect((await call(owner, "GET", "/v1/admin/ai-functions")).json()).toEqual(DEFAULTS);

    expect((await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { nonsense: false } })).statusCode).toBe(
      400,
    );
    const saved = await call(owner, "PUT", "/v1/admin/ai-functions", {
      functions: { placement: false, language_feedback: false },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json()).toEqual({
      functions: { placement: false, evidence: false, language_feedback: false },
      evidenceDocumentation: null,
    });
    // Switches left out stay as they are.
    expect(
      (await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { placement: true } })).json(),
    ).toMatchObject({ functions: { placement: true, evidence: false, language_feedback: false } });

    const [entry] = await ctx.services.sql<{ details: Record<string, boolean> }[]>`
      select details from audit_log where tenant_id = ${owner.user.tenantId} and action = 'ai_functions.changed' order by created_at limit 1`;
    expect(entry?.details).toEqual({ placement: false, language_feedback: false });
  });

  it("refuses placement while it is off, hides it, and lets it work again once it is on; other organisations keep theirs", async () => {
    const owner = await adult();
    const other = await adult();
    const conversationId = await placementConversation(owner);

    await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { placement: false } });
    expect((await call(owner, "GET", "/v1/companion/languages")).json().placement).toBe(false);
    expect((await call(owner, "GET", "/v1/me/features")).json() as MyFeatures).toMatchObject({
      placement: false,
      languageFeedback: true,
    });
    const refused = await call(owner, "POST", "/v1/companion/languages/fr/placement", { conversationId });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("ai_function_off");
    // A new placement conversation doesn't start either; practising does.
    const c = (await call(owner, "POST", "/v1/mentor/conversations", {})).json().conversation as { id: string };
    expect(
      (
        await call(owner, "POST", `/v1/mentor/conversations/${c.id}/messages`, {
          text: "Bonjour",
          partner: { language: "fr", placement: true },
        })
      ).json().error,
    ).toBe("ai_function_off");
    expect(
      (
        await call(owner, "POST", `/v1/mentor/conversations/${c.id}/messages`, {
          text: "Bonjour",
          partner: { language: "fr", level: "A1" },
        })
      ).statusCode,
    ).toBe(200);

    // Another organisation is not affected.
    expect((await call(other, "GET", "/v1/companion/languages")).json().placement).toBe(true);
    const theirs = await placementConversation(other);
    expect(
      (await call(other, "POST", "/v1/companion/languages/fr/placement", { conversationId: theirs })).statusCode,
    ).toBe(200);

    await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { placement: true } });
    expect((await call(owner, "GET", "/v1/me/features")).json().placement).toBe(true);
    const placed = await call(owner, "POST", "/v1/companion/languages/fr/placement", { conversationId });
    expect(placed.statusCode, placed.body).toBe(200);
    expect(placed.json().language).toMatchObject({ source: "placement" });
  });

  it("keeps learning evidence out of a finished session while evidence is off", async () => {
    const owner = await adult();
    await call(owner, "POST", "/v1/companion/languages", { language: "fr", level: "A1" });
    const practise = async () => {
      const s = (
        await call(owner, "POST", "/v1/companion/languages/fr/sessions", { mode: "guided", goal: "Im Café bestellen" })
      ).json().session as { id: string; conversationId: string };
      await call(owner, "POST", `/v1/mentor/conversations/${s.conversationId}/messages`, {
        text: "Je voudrais un café",
        sessionId: s.id,
      });
      return s;
    };
    await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { evidence: false } });
    const off = await call(owner, "POST", `/v1/companion/sessions/${(await practise()).id}/learned`, {});
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json()).toMatchObject({ summary: expect.any(String), evidence: null });
    const [{ n }] = (await ctx.services
      .sql`select count(*)::int as n from language_evidence where user_id = ${owner.user.id}`) as unknown as [
      { n: number },
    ];
    expect(n).toBe(0);

    await call(owner, "PUT", "/v1/admin/ai-functions", {
      functions: { evidence: true },
      evidenceDocumented: DOCUMENTED,
    });
    await call(owner, "PUT", "/v1/companion/language-evidence", { recording: true });
    const on = await call(owner, "POST", `/v1/companion/sessions/${(await practise()).id}/learned`, {});
    expect(on.json().evidence).toEqual(expect.arrayContaining([expect.objectContaining({ skill: "speaking" })]));
  });

  it("refuses feedback on pronunciation and language conversations while language feedback is off", async () => {
    const owner = await adult();
    await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { language_feedback: false } });
    expect((await call(owner, "GET", "/v1/me/features")).json().languageFeedback).toBe(false);

    const wav = Buffer.concat([Buffer.from("RIFF....WAVEfmt "), Buffer.alloc(4000, 1)]);
    const pronunciation = await ctx.app.inject({
      method: "POST",
      url: `/v1/me/pronunciation?${new URLSearchParams({ text: "Bonjour", language: "fr-FR" })}`,
      headers: { ...bearer(owner.token), "content-type": "audio/wav" },
      payload: wav,
    });
    expect(pronunciation.statusCode, pronunciation.body).toBe(403);
    expect(pronunciation.json().error).toBe("ai_function_off");

    const c = (await call(owner, "POST", "/v1/mentor/conversations", {})).json().conversation as { id: string };
    expect(
      (
        await call(owner, "POST", `/v1/mentor/conversations/${c.id}/messages`, {
          text: "Hola",
          partner: { language: "es", level: "A1" },
        })
      ).statusCode,
    ).toBe(200);
    const feedback = await call(owner, "POST", `/v1/mentor/conversations/${c.id}/partner-feedback`, {
      language: "es",
      level: "A1",
    });
    expect(feedback.statusCode).toBe(403);
    expect(feedback.json().error).toBe("ai_function_off");

    // Back on, it is no longer refused for the switch (what the AI then answers is the provider's).
    await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { language_feedback: true } });
    expect(
      (
        await call(owner, "POST", `/v1/mentor/conversations/${c.id}/partner-feedback`, { language: "es", level: "A1" })
      ).json().error,
    ).not.toBe("ai_function_off");
  });
});
