import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  aiSystemCards,
  type AiFunctionRecipientsView,
  type AiModelRole,
  type AiPurpose,
  type AuthResponse,
  type MySpeechRecognitionView,
} from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { AiKeys, inScope, insertConnection, saveRoutes, setModel } from "../src/ai/connections.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * ADR 0318: who receives each AI function's data, for the text that informs
 * employees, and who turns speech into text, for the notices of live captions and the Studio.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({
    ai: { ...loadConfig().ai, fallback: null },
  });
}, 120_000);
afterAll(async () => {
  await ctx.close();
});

const call = (u: AuthResponse, method: "GET" | "POST", url: string) =>
  ctx.app.inject({ method, url, headers: bearer(u.token) });

/** A provider of the organisation's AI with these models, serving these tasks (as Admin → Integrations → AI saves it). */
async function provider(
  owner: AuthResponse,
  vendor: "mistral" | "anthropic" | "compatible" | "openai",
  models: Partial<Record<AiModelRole, string>>,
  tasks: AiPurpose[],
) {
  const tenantId = owner.user.tenantId;
  await inScope(ctx.services.sql, tenantId, async (tx) => {
    const id = await insertConnection(
      tx,
      tenantId,
      new AiKeys({ keyring: ctx.services.keyring, kms: ctx.services.kms }),
      {
        name: vendor,
        vendor,
        apiKey: null,
        keyHint: null,
        endpoint: vendor === "compatible" ? "https://ai.example.test" : null,
      },
      null,
    );
    for (const [role, model] of Object.entries(models))
      await setModel(tx, tenantId, id, { role: role as AiModelRole, model: model! });
    await saveRoutes(tx, tenantId, Object.fromEntries(tasks.map((t) => [t, [id]])), false);
  });
  ctx.services.aiRouter.forget(tenantId);
}

describe("who receives each AI function's data (ADR 0318)", () => {
  it("names nobody before anything is connected, and only for the organisation's administrators", async () => {
    const owner = await signup(ctx.app);
    const res = await call(owner, "GET", "/v1/admin/ai-functions/recipients");
    expect(res.statusCode, res.body).toBe(200);
    const { recipients } = res.json() as AiFunctionRecipientsView;
    expect(Object.keys(recipients).sort()).toEqual(aiSystemCards.map((c) => c.key).sort());
    for (const r of Object.values(recipients)) expect(r).toEqual({ ai: [], services: [] });

    for (const role of ["trainer", "student"] as const) {
      const someone = await addUser(ctx.app, owner, role);
      expect((await call(someone, "GET", "/v1/admin/ai-functions/recipients")).statusCode).toBe(403);
    }
    expect((await ctx.app.inject({ method: "GET", url: "/v1/admin/ai-functions/recipients" })).statusCode).toBe(401);
  });

  it("names the vendors of the providers of each function's tasks and the services connected for it", async () => {
    const owner = await signup(ctx.app);
    await provider(owner, "anthropic", { standard: "claude-x", fast: "claude-y" }, ["chat.default"]);
    await provider(owner, "mistral", { transcription: "voxtral", speech: "voxtral-tts" }, [
      "transcription.media",
      "speech.narration",
    ]);
    const tenantId = owner.user.tenantId;
    await inScope(ctx.services.sql, tenantId, async (tx) => {
      await tx`insert into integration_settings (tenant_id, provider, api_key, key_hint) values (${tenantId}, 'deepl', 'sealed', '…1:fx'), (${tenantId}, 'liveavatar', 'sealed', '…ab')`;
      await tx`insert into slack_installations (tenant_id, team_id, team_name, bot_user_id, bot_token, scopes) values (${tenantId}, ${`T${tenantId.slice(0, 8)}`}, 'Team', 'U1', '{}'::jsonb, 'chat:write')`;
    });

    const { recipients } = (
      await call(owner, "GET", "/v1/admin/ai-functions/recipients")
    ).json() as AiFunctionRecipientsView;
    // Text tasks fall back to the default's provider; speech tasks to the transcripts' and narration's.
    expect(recipients.companion).toEqual({ ai: ["anthropic"], services: [] });
    expect(recipients.course_factory.ai).toEqual(["anthropic"]);
    expect(recipients.speech).toEqual({ ai: ["mistral"], services: [] });
    expect(recipients.media).toEqual({ ai: ["mistral"], services: ["deepl"] });
    // Without a voice model only the open-question drafting provider is listed.
    expect(recipients.live_tutor).toEqual({ ai: ["anthropic"], services: ["liveavatar"] });
    await provider(owner, "openai", { voice: "gpt-realtime" }, ["voice.agent"]);
    const withVoice = (
      await call(owner, "GET", "/v1/admin/ai-functions/recipients")
    ).json() as AiFunctionRecipientsView;
    expect(withVoice.recipients.live_tutor).toEqual({ ai: ["anthropic", "openai"], services: ["liveavatar"] });
    // Reassigning voice.agent updates the notice; it never borrows another organisation's provider.
    await inScope(ctx.services.sql, tenantId, (tx) => saveRoutes(tx, tenantId, { "voice.agent": [] }, false));
    ctx.services.aiRouter.forget(tenantId);
    expect(
      ((await call(owner, "GET", "/v1/admin/ai-functions/recipients")).json() as AiFunctionRecipientsView).recipients
        .live_tutor,
    ).toEqual({ ai: ["anthropic"], services: ["liveavatar"] });
    expect(recipients.knowledge_bot.services).toEqual(["slack"]);
    // The adaptive path runs on the server alone.
    expect(recipients.adaptive).toEqual({ ai: [], services: [] });

    // Another organisation's connections are not this one's.
    const other = await signup(ctx.app);
    expect(
      ((await call(other, "GET", "/v1/admin/ai-functions/recipients")).json() as AiFunctionRecipientsView).recipients
        .media,
    ).toEqual({ ai: [], services: [] });
  });
});

describe("who turns speech into text, for the notices (ADR 0318)", () => {
  it("is the organisation's own speech recognition once it has one, named by vendor", async () => {
    const owner = await signup(ctx.app);
    const before = (await call(owner, "GET", "/v1/me/speech-recognition")).json() as MySpeechRecognitionView;
    // Nothing of its own: the platform's, if the platform has one, else none.
    for (const by of [before.media, before.live]) if (by) expect(by.whose).toBe("platform");

    await provider(owner, "mistral", { transcription: "voxtral" }, ["transcription.media"]);
    const after = (await call(owner, "GET", "/v1/me/speech-recognition")).json() as MySpeechRecognitionView;
    // Live captions take the transcripts' providers until they have their own.
    expect(after).toEqual({
      media: { whose: "organisation", vendors: ["mistral"] },
      live: { whose: "organisation", vendors: ["mistral"] },
    });

    await provider(owner, "compatible", { transcription: "whisper" }, ["transcription.live"]);
    expect(((await call(owner, "GET", "/v1/me/speech-recognition")).json() as MySpeechRecognitionView).live).toEqual({
      whose: "organisation",
      vendors: ["compatible"],
    });

    // Every member may read it (the notice is theirs too); signed in only.
    const student = await addUser(ctx.app, owner, "student");
    expect((await call(student, "GET", "/v1/me/speech-recognition")).json()).toMatchObject({
      media: { whose: "organisation" },
    });
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me/speech-recognition" })).statusCode).toBe(401);
  });
});
