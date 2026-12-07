import { createPublicAiTestApp } from "./public-fixtures.js";
// Speech for AI providers: speech recognition and output as roles, narration, captions, the companion's voice,
// Mistral's voices, native pronunciation (ADR 0219) and the platform's speech. The speech servers and helpers are
// in ai-speech-fixtures.ts.
import { type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { speak } from "../src/ai/audio.js";
import { addUser, operatorSession, signup, uniqueSlug, type TestContext } from "./helpers.js";
import { url, speechFixtures } from "./ai-speech-fixtures.js";

let alpha: Server;
let beta: Server;
let gamma: Server;
let ctx: TestContext;
let operator: AuthResponse;
const {
  seen,
  failing,
  refusedVoices,
  speechServer,
  call,
  setup,
  tenantOf,
  provider,
  captioned,
  platformProvider,
  platformRouting,
} = speechFixtures(() => ctx);

beforeAll(async () => {
  alpha = speechServer("alpha");
  beta = speechServer("beta");
  gamma = speechServer("gamma", "mistral");
  await Promise.all([alpha, beta, gamma].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
  const opsSlug = uniqueSlug("ops");
  // As in production: no fallback, and no speech recognition from the server's configuration.
  ctx = await createPublicAiTestApp({
    ai: { ...loadConfig().ai, fallback: null },
  });
  operator = await operatorSession(ctx, `owner@${opsSlug}.test`);
}, 60_000);
afterAll(async () => {
  // The test database is shared: the next files expect no platform AI settings.
  await ctx.services.sql`delete from platform.ai_connections`;
  await ctx.services.sql`delete from platform.ai_scope_settings`;
  await ctx.close();
  alpha.close();
  beta.close();
  gamma.close();
});

describe("speech for AI providers", () => {
  it("adds speech recognition and speech output as roles, checked first; the first of each serves at once", async () => {
    const owner = await signup(ctx.app);

    // The models and voices a server offers, before the provider exists.
    const listed = await call(owner, "POST", "/v1/admin/ai/models/list", {
      kind: "transcription",
      vendor: "compatible",
      endpoint: url(alpha),
    });
    expect(listed.json().models.map((m: { id: string }) => m.id)).toContain("alpha-whisper");
    const voices = (
      await call(owner, "POST", "/v1/admin/ai/voices/list", { vendor: "compatible", endpoint: url(alpha) })
    ).json();
    expect(voices).toMatchObject({
      listed: true,
      voices: expect.arrayContaining([{ id: "de_heidi", label: "Heidi", languages: ["de"] }]),
    });
    // Vendors without speech have nothing to list, and no speech role.
    expect(
      (
        await call(owner, "POST", "/v1/admin/ai/voices/list", { vendor: "anthropic", apiKey: "sk-ant-test-123" })
      ).json(),
    ).toEqual({ voices: [], listed: true });
    const anthropic = await call(owner, "POST", "/v1/admin/ai/connections", {
      vendor: "anthropic",
      apiKey: "sk-ant-test-123",
      models: { transcription: "x" },
    });
    expect(anthropic.json().error).toBe("validation_failed");

    // An own server's speech output needs its voice; both models are asked once before saving.
    expect(
      (
        await call(owner, "POST", "/v1/admin/ai/connections", {
          vendor: "compatible",
          endpoint: url(alpha),
          models: { speech: "alpha-tts" },
        })
      ).json().error,
    ).toBe("validation_failed");
    seen.length = 0;
    const a = await provider(
      owner,
      alpha,
      { transcription: "alpha-whisper", speech: "alpha-tts" },
      { name: "Alpha voice", voice: "de_heidi", prices: { transcription: { input: 0.5, output: null } } },
    );
    expect(seen.map((s) => s.path)).toEqual(expect.arrayContaining(["/v1/audio/transcriptions", "/v1/audio/speech"]));
    expect(seen.find((s) => s.path === "/v1/audio/speech")).toMatchObject({ model: "alpha-tts", voice: "de_heidi" });

    const ai = await setup(owner);
    expect(ai.routes).toEqual({ "transcription.media": [a], "speech.narration": [a] });
    expect(ai.connections[0]!.models).toMatchObject({
      transcription: { kind: "transcription", model: "alpha-whisper", inputPrice: 0.5, voice: null },
      speech: { kind: "speech", model: "alpha-tts", voice: "de_heidi" },
    });

    // A new voice is heard once before it is kept.
    seen.length = 0;
    const changed = await call(owner, "PATCH", `/v1/admin/ai/connections/${a}`, { voice: "v-2" });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(seen).toEqual([expect.objectContaining({ path: "/v1/audio/speech", voice: "v-2" })]);
    expect((await setup(owner)).connections[0]!.models.speech!.voice).toBe("v-2");
  });

  it("gives speech tasks only providers with that model; narration keeps to one", async () => {
    const owner = await signup(ctx.app);
    const a = await provider(
      owner,
      alpha,
      { standard: "alpha-chat", transcription: "alpha-whisper", speech: "alpha-tts" },
      { voice: "v-2" },
    );
    const b = await provider(owner, beta, { standard: "beta-chat", speech: "beta-tts" }, { voice: "v-2" });
    const routing = (routes: object) =>
      call(owner, "PUT", "/v1/admin/ai/routing", { routes: { "chat.default": [a], ...routes } });

    const noModel = await routing({ "transcription.live": [b] });
    expect(noModel.json()).toMatchObject({
      error: "validation_failed",
      message: expect.stringContaining("has no speech recognition model"),
    });
    const two = await routing({ "speech.narration": [a, b] });
    expect(two.json()).toMatchObject({
      error: "validation_failed",
      message: expect.stringContaining("only one provider"),
    });
    expect(
      (await routing({ "speech.narration": [b], "speech.companion": [a, b], "transcription.media": [a] })).statusCode,
    ).toBe(200);
    expect((await setup(owner)).routes).toMatchObject({
      "speech.narration": [b],
      "speech.companion": [a, b],
      "transcription.media": [a],
    });

    // Removing a provider's speech model takes it off the speech tasks it can't serve any more.
    expect((await call(owner, "PATCH", `/v1/admin/ai/connections/${b}`, { models: { speech: null } })).statusCode).toBe(
      200,
    );
    const after = (await setup(owner)).routes;
    expect(after["speech.narration"]).toBeUndefined();
    expect(after["speech.companion"]).toEqual([a]);
  });

  it("captions with the transcripts' providers until live captions get their own, with fallback and the cost recorded", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const a = await provider(
      owner,
      alpha,
      { transcription: "alpha-whisper" },
      { prices: { transcription: { input: 0.5, output: null } } },
    );
    const b = await provider(owner, beta, { transcription: "beta-whisper" });
    const room = await captioned(trainer);
    expect((await room.on()).statusCode).toBe(200);

    // Live captions have no providers of their own: the video transcripts' serve them.
    let said = await room.say();
    expect(said.statusCode, said.body).toBe(201);
    expect(said.json().line.text).toBe("Gesagt bei alpha.");
    const tenantId = await tenantOf(owner);
    const [usage] = await ctx.services.sql<
      { feature: string; purpose: string; connectionId: string; costEur: string }[]
    >`
      select feature, purpose, connection_id, cost_eur from ai_usage where tenant_id = ${tenantId} order by id desc limit 1
    `;
    // Six seconds at 0.50 € a minute.
    expect(usage).toMatchObject({ feature: "transcription_live", purpose: "transcription.live", connectionId: a });
    expect(Number(usage!.costEur)).toBeCloseTo(0.05, 6);

    // Their own providers, in order; when the first is down, the next one answers.
    expect(
      (
        await call(owner, "PUT", "/v1/admin/ai/routing", {
          routes: { "transcription.media": [a], "transcription.live": [b, a] },
        })
      ).statusCode,
    ).toBe(200);
    said = await room.say();
    expect(said.json().line.text).toBe("Gesagt bei beta.");
    failing.add("beta-whisper");
    try {
      said = await room.say();
      expect(said.json().line.text).toBe("Gesagt bei alpha.");
    } finally {
      failing.delete("beta-whisper");
      ctx.services.aiRouter.breaker.reset();
    }
  });

  it("reads the companion's answers aloud with the voice of the companion's AI", async () => {
    const owner = await signup(ctx.app);
    const a = await provider(owner, alpha, { standard: "alpha-chat" });
    expect((await call(owner, "GET", "/v1/me/features")).json().companionVoice).toBe(false);
    expect((await call(owner, "POST", "/v1/mentor/speech", { text: "Hallo" })).json().error).toBe(
      "speech_not_connected",
    );

    // Mistral's voices, page by page, as speakers by language: presets by their slug, the older
    // voices (one per mood) as one speaker with their moods, the newer ones with moods as marks.
    const mistralVoices = await call(owner, "POST", "/v1/admin/ai/voices/list", {
      vendor: "mistral",
      apiKey: "mistral-test-key-123",
      endpoint: url(gamma),
    });
    expect(mistralVoices.json()).toEqual({
      listed: true,
      voices: [
        { id: "voice_481", label: "Heidi", languages: ["de"], tags: true },
        { id: "en_paul", label: "Paul", languages: ["en"], moods: ["confident", "happy", "neutral"] },
        { id: "voice_592", label: "Marie", languages: ["fr"], tags: true },
        // A saved voice of the account is a real person's: blocked until the register has their consent (ADR 0315).
        { id: "uuid-2", label: "Eigene Stimme", tags: true, own: true, consent: "missing" },
      ],
    });

    // Mistral's API: the voice as voice_id, the audio in base64. The provider's voice is German.
    // Voxtral TTS 3: it reads the newer voices too.
    const g = await provider(
      owner,
      gamma,
      { speech: "voxtral-mini-tts-3-0" },
      {
        vendor: "mistral",
        apiKey: "mistral-test-key-123",
        voice: "voice_481",
        prices: { speech: { input: 20, output: null } },
      },
    );
    expect((await setup(owner)).routes).toMatchObject({ "chat.default": [a], "speech.narration": [g] });
    expect((await call(owner, "GET", "/v1/me/features")).json().companionVoice).toBe(true);
    await ctx.services.sql`update users set locale = 'de' where id = ${owner.user.id}`;

    // A German listener hears the provider's German voice, in the companion's mood as a mark.
    const spoken = await call(owner, "POST", "/v1/mentor/speech", { text: "Guten Morgen" });
    expect(spoken.statusCode, spoken.body).toBe(200);
    expect(spoken.headers["content-type"]).toContain("audio/mpeg");
    expect(spoken.rawPayload.toString()).toBe("ID3 audio from gamma in voice_481");
    expect(seen.at(-1)).toMatchObject({ server: "gamma", text: "[emotion=warm]Guten Morgen", voice: "voice_481" });
    const [usage] = await ctx.services.sql<{ feature: string; costEur: string }[]>`
      select feature, cost_eur from ai_usage where tenant_id = ${await tenantOf(owner)} order by id desc limit 1
    `;
    // Twelve characters at 20 € a million (the mark isn't read).
    expect(usage!.feature).toBe("speech_companion");
    expect(Number(usage!.costEur)).toBeCloseTo((12 / 1_000_000) * 20, 9);
    // A partner's French passage, read again later, takes a French voice (ADR 0219).
    const french = await call(owner, "POST", "/v1/mentor/speech", { text: "Bonjour", language: "fr" });
    expect(french.statusCode, french.body).toBe(200);
    expect(seen.at(-1)).toMatchObject({ voice: "voice_592", text: expect.stringContaining("Bonjour") });

    // Mistral refuses the voice: once more without the mark, then the provider's, then its default.
    refusedVoices.add("voice_481");
    try {
      seen.length = 0;
      const fallback = await call(owner, "POST", "/v1/mentor/speech", { text: "Guten Abend" });
      expect(fallback.statusCode, fallback.body).toBe(200);
      expect(fallback.rawPayload.toString()).toBe("ID3 audio from gamma in en_paul_neutral");
      expect(seen.map((x) => `${x.voice}|${x.text}`)).toEqual([
        "voice_481|[emotion=warm]Guten Abend",
        "voice_481|Guten Abend",
        "en_paul_neutral|Guten Abend",
      ]);
      // When no voice reads, the answer says what the provider said.
      refusedVoices.add("en_paul_neutral");
      const none = await call(owner, "POST", "/v1/mentor/speech", { text: "Guten Abend" });
      expect(none.json()).toMatchObject({
        error: "integration_provider",
        message: expect.stringContaining("voice not found"),
      });
    } finally {
      refusedVoices.clear();
      ctx.services.aiRouter.breaker.reset();
    }

    // A long answer goes to Mistral in pieces, each with the mood's mark; the audio is one.
    seen.length = 0;
    const long = Array.from({ length: 60 }, (_, i) => `Das ist Satz Nummer ${i + 1} einer langen Antwort.`).join(" ");
    const read = await call(owner, "POST", "/v1/mentor/speech", { text: long });
    expect(read.statusCode).toBe(200);
    expect(seen.length).toBeGreaterThan(1);
    expect(
      seen.every((x) => x.text!.startsWith("[emotion=warm]") && x.text!.length <= 1200 + "[emotion=warm]".length),
    ).toBe(true);
    expect(seen.map((x) => x.text!.replace("[emotion=warm]", "")).join(" ")).toBe(long);
    expect(read.rawPayload.toString()).toBe("ID3 audio from gamma in voice_481".repeat(seen.length));

    // My voice: the speakers in my language (and those that name none), the one reading now.
    expect((await call(owner, "GET", "/v1/me/voice")).json()).toEqual({
      available: true,
      whose: "organisation",
      reason: null,
      vendor: "mistral",
      language: "de",
      wanted: "de",
      fallback: false,
      voices: [
        { id: "voice_481", label: "Heidi", languages: ["de"], tags: true },
        { id: "uuid-2", label: "Eigene Stimme", tags: true, own: true, consent: "missing" },
      ],
      listed: true,
      chosen: null,
      current: "voice_481",
      moods: true,
      limited: false,
    });
    // My own choice: an older speaker reads in its variant for the companion's mood.
    expect((await call(owner, "PUT", "/v1/me/voice", { voice: "nope" })).json().error).toBe("validation_failed");
    expect((await call(owner, "PUT", "/v1/me/voice", { voice: "en_paul" })).statusCode).toBe(200);
    expect((await call(owner, "GET", "/v1/me/voice")).json()).toMatchObject({ chosen: "en_paul", current: "en_paul" });
    await call(owner, "POST", "/v1/mentor/speech", { text: "Hallo" });
    expect(seen.at(-1)).toMatchObject({ server: "gamma", text: "Hallo", voice: "en_paul_happy" });
    // An English colleague without a choice: an English speaker, not my choice or the German voice.
    const colleague = await addUser(ctx.app, owner, "trainer");
    await ctx.services.sql`update users set locale = 'en' where id = ${colleague.user.id}`;
    await call(colleague, "POST", "/v1/mentor/speech", { text: "Hi" });
    expect(seen.at(-1)).toMatchObject({ server: "gamma", voice: "en_paul_happy", text: "Hi" });
    // Back to the automatic one.
    expect((await call(owner, "PUT", "/v1/me/voice", { voice: null })).statusCode).toBe(200);
    await call(owner, "POST", "/v1/mentor/speech", { text: "Hallo" });
    expect(seen.at(-1)).toMatchObject({ voice: "voice_481", text: "[emotion=warm]Hallo" });

    // The companion's own voice, first; a failing one hands over to the next.
    const b = await provider(owner, beta, { speech: "beta-tts" }, { voice: "nova" });
    expect(
      (
        await call(owner, "PUT", "/v1/admin/ai/routing", {
          routes: { "chat.default": [a], "speech.narration": [g], "speech.companion": [b, g] },
        })
      ).statusCode,
    ).toBe(200);
    expect((await call(owner, "POST", "/v1/mentor/speech", { text: "Eins" })).rawPayload.toString()).toBe(
      "ID3 audio from beta in nova",
    );
    // Other vendors: my choice is just the voice, their tone comes on its own.
    expect((await call(owner, "GET", "/v1/me/voice")).json()).toMatchObject({
      vendor: "compatible",
      moods: false,
      current: "nova",
    });
    failing.add("beta-tts");
    try {
      expect((await call(owner, "POST", "/v1/mentor/speech", { text: "Zwei" })).rawPayload.toString()).toBe(
        "ID3 audio from gamma in voice_481",
      );
    } finally {
      failing.delete("beta-tts");
      ctx.services.aiRouter.breaker.reset();
    }
  });

  it("offers only the older voices with Mistral's older speech model", async () => {
    const owner = await signup(ctx.app);
    await provider(owner, alpha, { standard: "alpha-chat" });
    await ctx.services.sql`update users set locale = 'de' where id = ${owner.user.id}`;
    // The older model refuses the newer voices ("voice is not supported for speech v1"): Heidi can't be its voice.
    const older = {
      vendor: "mistral",
      apiKey: "mistral-test-key-123",
      endpoint: url(gamma),
      models: { speech: "voxtral-mini-tts-2603" },
    };
    const heidi = await call(owner, "POST", "/v1/admin/ai/connections", { ...older, voice: "voice_481" });
    expect(heidi.json()).toMatchObject({
      error: "voice_needs_newer_model",
      message: expect.stringContaining("voxtral-mini-tts-3-0"),
    });
    expect((await call(owner, "POST", "/v1/admin/ai/connections", older)).statusCode).toBe(201);
    // Only the older voices: Paul reads by default (English: there is no German older voice).
    expect((await call(owner, "GET", "/v1/me/voice")).json()).toMatchObject({
      available: true,
      limited: true,
      voices: [{ id: "en_paul", label: "Paul", languages: ["en"], moods: ["confident", "happy", "neutral"] }],
    });
    expect((await call(owner, "PUT", "/v1/me/voice", { voice: "voice_481" })).json().error).toBe("validation_failed");
    seen.length = 0;
    expect((await call(owner, "POST", "/v1/mentor/speech", { text: "Hallo" })).statusCode).toBe(200);
    expect(seen[0]).toMatchObject({ server: "gamma", model: "voxtral-mini-tts-2603" });
  });

  it("moves the one-step speech recognition onto a provider", async () => {
    const owner = await signup(ctx.app);
    const put = await call(owner, "PUT", "/v1/admin/integrations/speech", {
      endpoint: url(alpha),
      model: "alpha-whisper",
    });
    expect(put.statusCode, put.body).toBe(200);
    const ai = await setup(owner);
    expect(ai.connections).toHaveLength(1);
    expect(ai.connections[0]!.models.transcription).toMatchObject({ model: "alpha-whisper" });
    expect(ai.routes["transcription.media"]).toEqual([ai.connections[0]!.id]);
  });
});

describe("native pronunciation (ADR 0219)", () => {
  it("tells speech models that take instructions the text's language; the older ones get none", async () => {
    const link = { vendor: "compatible" as const, endpoint: url(alpha), apiKey: null, voice: "shimmer" };
    seen.length = 0;
    await speak({ ...link, model: "gpt-4o-mini-tts" }, "Je voudrais un café.", "fr");
    await speak({ ...link, model: "tts-1" }, "Je voudrais un café.", "fr");
    await speak({ ...link, model: "gpt-4o-mini-tts" }, "Hallo.");
    expect(seen[0]).toMatchObject({
      model: "gpt-4o-mini-tts",
      instructions: expect.stringContaining("native French speaker"),
    });
    expect(seen[1]!.instructions).toBeUndefined();
    expect(seen[2]!.instructions).toBeUndefined();
  });
});

describe("the platform's speech", () => {
  it("serves organisations without their own speech recognition while the platform's AI is on", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const room = await captioned(trainer);
    expect((await room.on()).json().error).toBe("captions_unavailable");

    const p = await platformProvider(beta, { standard: "beta-chat", transcription: "beta-whisper" });
    // Switched off, the platform's speech serves no one.
    expect((await room.on()).json().error).toBe("captions_unavailable");
    await platformRouting(true, { "chat.default": [p], "transcription.media": [p] });
    expect((await room.on()).statusCode).toBe(200);
    const said = await room.say();
    expect(said.json().line.text).toBe("Gesagt bei beta.");
    const [usage] = await ctx.services.sql<{ provider: string; connectionId: string }[]>`
      select provider, connection_id from ai_usage where tenant_id = ${await tenantOf(owner)} order by id desc limit 1
    `;
    expect(usage).toMatchObject({ provider: "platform:compatible", connectionId: p });
    await platformRouting(false, { "chat.default": [p] });
  });

  it("lets platform accounts choose the platform's voice, and says why none reads", async () => {
    // A platform session: no voice yet on the platform.
    expect((await call(operator, "GET", "/v1/me/voice")).json()).toMatchObject({
      available: false,
      whose: "platform",
      reason: "no_voice",
    });
    // In an organisation without speech output, and for learners it offers no AI.
    const owner = await signup(ctx.app);
    expect((await call(owner, "GET", "/v1/me/voice")).json()).toMatchObject({
      available: false,
      whose: "organisation",
      reason: "no_voice",
    });
    const student = await addUser(ctx.app, owner, "student");
    expect((await call(student, "GET", "/v1/me/voice")).json()).toMatchObject({
      available: false,
      reason: "ai_not_offered",
    });

    const p = await platformProvider(beta, { standard: "beta-chat", speech: "beta-tts" }, "de_heidi");
    await platformRouting(true, { "chat.default": [p], "speech.narration": [p] });
    try {
      expect((await call(operator, "GET", "/v1/me/voice")).json()).toMatchObject({
        available: true,
        whose: "platform",
        vendor: "compatible",
        current: "de_heidi",
        chosen: null,
      });
      // Kept with the account.
      expect((await call(operator, "PUT", "/v1/me/voice", { voice: "v-2" })).statusCode).toBe(200);
      expect((await call(operator, "GET", "/v1/me/voice")).json()).toMatchObject({ chosen: "v-2", current: "v-2" });
      const [kept] = await ctx.services.sql<
        { voice: string }[]
      >`select voice from account_voices where account_id = ${operator.user.id} and connection_id = ${p}`;
      expect(kept!.voice).toBe("v-2");
      // A sample in my language: a voice before choosing it, else mine.
      expect((await call(operator, "POST", "/v1/me/voice/sample", { voice: "de_heidi" })).statusCode).toBe(200);
      expect(seen.at(-1)).toMatchObject({ server: "beta", voice: "de_heidi", text: expect.stringMatching(/^Hello!/) });
      expect((await call(operator, "POST", "/v1/me/voice/sample", {})).statusCode).toBe(200);
      expect(seen.at(-1)).toMatchObject({ voice: "v-2" });
      expect((await call(operator, "POST", "/v1/me/voice/sample", { voice: "nope" })).json().error).toBe(
        "validation_failed",
      );
      // The platform's own learners hear it in a course, with the choice of their account.
      const learner = await addUser(ctx.app, owner, "student");
      await ctx.services.sql`update users set external = true where id = ${learner.user.id}`;
      expect((await call(learner, "GET", "/v1/me/voice")).json()).toMatchObject({
        available: true,
        whose: "platform",
        current: "de_heidi",
      });
      expect((await call(learner, "PUT", "/v1/me/voice", { voice: "v-2" })).statusCode).toBe(200);
      seen.length = 0;
      expect((await call(learner, "POST", "/v1/mentor/speech", { text: "Hallo" })).statusCode).toBe(200);
      expect(seen.at(-1)).toMatchObject({ server: "beta", voice: "v-2" });
    } finally {
      await platformRouting(false, { "chat.default": [p] });
    }
  });
});
