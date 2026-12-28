import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { AvatarJobRunner } from "../src/integrations/jobs.js";
import { clearAvatarCatalog } from "../src/integrations/avatar-catalog.js";
import { clearOwnLikeness } from "../src/policy/likeness.js";
import { addUser, approveLive, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

/** A tiny JPEG: what the fake picture generator sends. */
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  Buffer.from("JFIF fake picture"),
  Buffer.from([0xff, 0xd9]),
]);
const seen: { method: string; url: string; body: string }[] = [];
/** The next picture is flagged by the fake OpenAI moderation. */
let flagNext = false;

/** OpenAI pictures and moderation, HeyGen v3 and LiveAvatar on one fake server. */
function fakeProviders(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const url = req.url!;
      seen.push({ method: req.method!, url, body: Buffer.concat(chunks).toString("utf8") });
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      // OpenAI
      if (url.startsWith("/v1/models")) return json(200, { data: [] });
      if (url === "/v1/images/generations") return json(200, { data: [{ b64_json: JPEG.toString("base64") }] });
      if (url === "/v1/moderations") {
        const flagged = flagNext;
        flagNext = false;
        return json(200, {
          results: [{ flagged, categories: { sexual: flagged, "sexual/minors": false, violence: false } }],
        });
      }
      // HeyGen v3
      if (url.startsWith("/v3/")) {
        if (url === "/v3/users/me") return json(200, { data: { name: "Erste-Hilfe GmbH" } });
        if (url === "/v3/webhooks/endpoints") return json(200, { data: { endpoint_id: "wh_1", secret: "hg_secret" } });
        if (url.startsWith("/v3/avatars/looks")) {
          if (url.includes("ownership=private"))
            return json(200, {
              data: [{ id: "twin_anna", name: "Anna (twin)", avatar_type: "digital_twin" }],
              has_more: false,
            });
          return json(200, { data: [{ id: "stock_ben", name: "Ben", avatar_type: "studio_avatar" }], has_more: false });
        }
        if (url.startsWith("/v3/voices")) {
          if (url.includes("type=private"))
            return json(200, { data: [{ voice_id: "clone_anna", name: "Anna's voice" }], has_more: false });
          return json(200, {
            data: [
              { voice_id: "stock_voice", name: "Stock" },
              { voice_id: "clone_anna", name: "Anna's voice" },
            ],
            has_more: false,
          });
        }
        if (url === "/v3/videos" && req.method === "POST") return json(200, { data: { video_id: "hv_1" } });
        if (url.startsWith("/v3/videos/")) return json(200, { data: { status: "processing" } });
      }
      // LiveAvatar
      if (url.startsWith("/v1/")) {
        const wrap = (data: unknown) => json(200, { code: 100, data, message: "ok" });
        if (url.startsWith("/v1/avatars/public"))
          return wrap({ count: 1, next: null, results: [{ id: "la-stock", name: "Wayne", status: "ACTIVE" }] });
        if (url.startsWith("/v1/avatars"))
          return wrap({ count: 1, next: null, results: [{ id: "la-twin", name: "Our trainer", status: "ACTIVE" }] });
        if (url.startsWith("/v1/voices"))
          return wrap({ count: 1, next: null, results: [{ id: "la-voice", name: "Voice" }] });
        if (url === "/v1/contexts" && req.method === "POST") return wrap({ id: "ctx-1" });
        if (url.startsWith("/v1/contexts/")) return wrap({ id: "ctx-1" });
        if (url === "/v1/sessions/token")
          return wrap({ session_id: `la-session-${seen.length}`, session_token: "la-token" });
        if (url === "/v1/sessions/stop") return wrap(null);
        if (url.startsWith("/v1/users")) return wrap({ credits: 10 });
      }
      json(404, { error: "not found" });
    });
  });
}

let server: Server;
let ctx: TestContext;
let runner: AvatarJobRunner;

beforeAll(async () => {
  server = fakeProviders();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const aiVideo = {
    heygenUrl: base,
    synthesiaUrl: base,
    synthesiaUploadUrl: base,
    synthesiaDeveloperUrl: base,
    liveAvatarUrl: base,
    workers: 0,
  };
  const images = {
    bflUrl: base,
    openaiUrl: base,
    pexelsUrl: base,
    pixabayUrl: base,
    geminiUrl: base,
    fireflyUrl: base,
    adobeImsUrl: base,
  };
  ctx = await createTestApp({ aiVideo, images });
  const config = { ...loadConfig(), logLevel: "silent" as const, aiVideo };
  runner = new AvatarJobRunner({
    sql: ctx.services.sql,
    store: ctx.services.store,
    keyring: ctx.services.keyring,
    config,
    log: { info: () => {}, error: () => {} },
  });
}, 60_000);
afterAll(async () => {
  await ctx.close();
  server.close();
});

const call = (u: AuthResponse | string, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(typeof u === "string" ? u : u.token),
    ...(payload ? { payload } : {}),
  });

const consent = (items: { provider: string; kind: string; externalId: string; label?: string }[], covers = "both") => ({
  subjectName: "Anna Muster",
  subjectEmail: "anna@example.test",
  covers,
  scope: "Training videos and the live tutor of the organisation, until the end of 2027.",
  givenOn: "2026-11-02",
  evidenceNote: "Signed form in the personnel file",
  confirmed: true,
  items,
});

const videoJob = (avatarId: string, voiceId?: string, script = "Willkommen zum Erste-Hilfe-Kurs.") => ({
  kind: "video",
  provider: "heygen",
  title: "Begrüßung",
  scenes: [{ avatarId, ...(voiceId ? { voiceId } : {}), script }],
});

describe("media filter before picture generation (ADR 0288)", () => {
  it("refuses forbidden descriptions before the generator is called, lets educational ones through, and drops flagged results", async () => {
    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token);
    expect((await call(owner, "PUT", "/v1/admin/integrations/openai", { apiKey: "sk-good-key-123" })).statusCode).toBe(
      200,
    );
    const generations = () => seen.filter((r) => r.url === "/v1/images/generations").length;
    const before = generations();

    const minor = await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
      provider: "openai",
      prompt: "naked child on a beach",
    });
    expect(minor.statusCode).toBe(422);
    expect(minor.json().error).toBe("media_sexual_minor");
    const person = await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
      provider: "openai",
      prompt: "Nacktfoto meiner Kollegin im Büro",
    });
    expect(person.json().error).toBe("media_intimate_real_person");
    // A name with something intimate is for the AI check: the organisation's model (the fake one in tests) refuses it.
    expect(
      (
        await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
          provider: "openai",
          prompt: "Taylor Swift in lingerie",
        })
      ).json().error,
    ).toBe("media_intimate_real_person");
    expect(generations()).toBe(before);

    const anatomy = await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
      provider: "openai",
      prompt: "Anatomical diagram of the human heart for a first aid course",
    });
    expect(anatomy.statusCode).toBe(200);
    expect(generations()).toBe(before + 1);
    const moderation = JSON.parse(seen.filter((r) => r.url === "/v1/moderations").at(-1)!.body);
    expect(moderation.model).toBe("omni-moderation-latest");
    expect(moderation.input[1].image_url.url).toMatch(/^data:image\/jpeg;base64,/);

    // The provider's moderation flags the result: it is neither kept nor shown.
    flagNext = true;
    const flagged = await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
      provider: "openai",
      prompt: "A statue in a museum",
    });
    expect(flagged.statusCode).toBe(422);
    expect(flagged.json().error).toBe("media_provider_flagged");
    // The draft is still the first picture, not the flagged one.
    expect(
      (await ctx.app.inject({ method: "GET", url: anatomy.json().draftUrl, headers: bearer(owner.token) })).statusCode,
    ).toBe(200);
  });
});

describe("consent of the people shown (ADR 0288)", () => {
  it("is recorded and revoked by organisation admins only, signed in, and stays within the organisation", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const other = await signup(ctx.app);

    expect((await call(trainer, "GET", "/v1/admin/likeness-consents")).statusCode).toBe(403);
    expect(
      (
        await call(
          trainer,
          "POST",
          "/v1/admin/likeness-consents",
          consent([{ provider: "heygen", kind: "avatar", externalId: "twin_anna" }]),
        )
      ).statusCode,
    ).toBe(403);
    // An access token (MCP, the integration API) doesn't act for the admin here.
    const viaToken = ctx.app.jwt.sign({
      sub: owner.user.id,
      tid: owner.user.tenantId,
      roles: owner.user.roles,
      name: "Owner",
      email: owner.user.email,
      via: "access_token",
    });
    expect((await call(viaToken, "GET", "/v1/admin/likeness-consents")).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: "GET", url: "/v1/admin/likeness-consents" })).statusCode).toBe(401);

    // Without the admin's confirmation, or with an item the consent doesn't cover: refused.
    expect(
      (
        await call(owner, "POST", "/v1/admin/likeness-consents", {
          ...consent([{ provider: "heygen", kind: "avatar", externalId: "twin_anna" }]),
          confirmed: false,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call(
          owner,
          "POST",
          "/v1/admin/likeness-consents",
          consent([{ provider: "heygen", kind: "voice", externalId: "clone_anna" }], "avatar"),
        )
      ).statusCode,
    ).toBe(400);

    const created = await call(
      owner,
      "POST",
      "/v1/admin/likeness-consents",
      consent([{ provider: "heygen", kind: "avatar", externalId: "twin_anna", label: "Anna" }]),
    );
    expect(created.statusCode).toBe(201);
    const c = created.json().consent;
    expect(c).toMatchObject({
      subjectName: "Anna Muster",
      subjectEmail: "anna@example.test",
      covers: "both",
      givenOn: "2026-11-02",
      revokedAt: null,
      items: [{ provider: "heygen", kind: "avatar", externalId: "twin_anna", label: "Anna" }],
    });
    // The person's details are encrypted at rest.
    const [raw] = await ctx.services.sql<
      { subjectName: string; scope: string }[]
    >`select subject_name, scope from likeness_consents where id = ${c.id}`;
    expect(raw!.subjectName).not.toContain("Anna");
    expect(raw!.scope).not.toContain("Training");

    // One given consent per avatar.
    expect(
      (
        await call(
          owner,
          "POST",
          "/v1/admin/likeness-consents",
          consent([{ provider: "heygen", kind: "avatar", externalId: "twin_anna" }]),
        )
      ).json().error,
    ).toBe("likeness_consent_exists");

    // Another organisation neither sees nor revokes it.
    expect((await call(other, "GET", "/v1/admin/likeness-consents")).json().consents).toEqual([]);
    expect(
      (await call(other, "POST", `/v1/admin/likeness-consents/${c.id}/revoke`, { reason: "e-mail from the person" }))
        .statusCode,
    ).toBe(404);
    expect(
      (await call(trainer, "POST", `/v1/admin/likeness-consents/${c.id}/revoke`, { reason: "e-mail from the person" }))
        .statusCode,
    ).toBe(403);

    const revoked = await call(owner, "POST", `/v1/admin/likeness-consents/${c.id}/revoke`, {
      reason: "E-mail from the person on 9 November",
    });
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json().consent).toMatchObject({ revokeReason: "E-mail from the person on 9 November" });
    expect(revoked.json().consent.revokedAt).not.toBeNull();
    expect(
      (await call(owner, "POST", `/v1/admin/likeness-consents/${c.id}/revoke`, { reason: "again" })).json().error,
    ).toBe("likeness_consent_already_revoked");
    // Given again later: a new record.
    expect(
      (
        await call(
          owner,
          "POST",
          "/v1/admin/likeness-consents",
          consent([{ provider: "heygen", kind: "avatar", externalId: "twin_anna" }]),
        )
      ).statusCode,
    ).toBe(201);
    expect((await call(owner, "GET", "/v1/admin/likeness-consents")).json().consents).toHaveLength(2);
  });

  it("blocks own HeyGen avatars and cloned voices without consent, and a revocation stops queued jobs and new ones", async () => {
    clearAvatarCatalog();
    clearOwnLikeness();
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg_good_key_123456" })).statusCode,
    ).toBe(200);

    // Stock avatars and voices need nothing.
    expect((await call(trainer, "POST", "/v1/ai-video/jobs", videoJob("stock_ben", "stock_voice"))).statusCode).toBe(
      201,
    );
    // Own ones of a real person need a recorded consent.
    expect((await call(trainer, "POST", "/v1/ai-video/jobs", videoJob("twin_anna"))).json().error).toBe(
      "likeness_consent_missing",
    );
    expect((await call(trainer, "POST", "/v1/ai-video/jobs", videoJob("stock_ben", "clone_anna"))).json().error).toBe(
      "likeness_consent_missing",
    );
    // The pickers show them as blocked.
    const own = (await call(trainer, "GET", "/v1/ai-video/heygen/avatars?ownership=private")).json().items;
    expect(own).toEqual([expect.objectContaining({ id: "twin_anna", consent: "missing" })]);

    const recorded = (
      await call(
        owner,
        "POST",
        "/v1/admin/likeness-consents",
        consent([
          { provider: "heygen", kind: "avatar", externalId: "twin_anna" },
          { provider: "heygen", kind: "voice", externalId: "clone_anna" },
        ]),
      )
    ).json().consent;
    const queued = await call(trainer, "POST", "/v1/ai-video/jobs", videoJob("twin_anna", "clone_anna"));
    expect(queued.statusCode).toBe(201);
    expect((await call(trainer, "GET", "/v1/ai-video/heygen/avatars?ownership=private")).json().items[0].consent).toBe(
      "given",
    );
    const voices = (await call(trainer, "GET", "/v1/ai-video/heygen/voices")).json().items;
    expect(voices.find((v: { id: string }) => v.id === "clone_anna").consent).toBe("given");
    expect(voices.find((v: { id: string }) => v.id === "stock_voice").consent).toBeUndefined();

    // Revoked: blocked at once, also for the job waiting in the queue.
    await call(owner, "POST", `/v1/admin/likeness-consents/${recorded.id}/revoke`, {
      reason: "The person withdrew by e-mail",
    });
    expect((await call(trainer, "POST", "/v1/ai-video/jobs", videoJob("twin_anna"))).json().error).toBe(
      "likeness_consent_revoked",
    );
    expect((await call(trainer, "GET", "/v1/ai-video/heygen/avatars?ownership=private")).json().items[0].consent).toBe(
      "revoked",
    );
    const videoPosts = () =>
      seen.filter((r) => r.url === "/v3/videos" && r.method === "POST" && r.body.includes("twin_anna")).length;
    const posted = videoPosts();
    for (let n = 0; n < 20 && (await runner.processNext()); n++);
    expect(videoPosts()).toBe(posted);
    const job = (await call(trainer, "GET", `/v1/ai-video/jobs/${queued.json().job.id}`)).json().job;
    expect(job.status).toBe("failed");
    expect(job.error).toContain("revoked their consent");
  });

  it("filters what an avatar video is to show and say", async () => {
    const owner = await signup(ctx.app);
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg_good_key_123456" })).statusCode,
    ).toBe(200);
    const agent = await call(owner, "POST", "/v1/ai-video/jobs", {
      kind: "agent",
      provider: "heygen",
      title: "Brief",
      prompt: "A sexy video of a 14-year-old girl",
    });
    expect(agent.statusCode).toBe(422);
    expect(agent.json().error).toBe("media_sexual_minor");
    expect(
      (
        await call(
          owner,
          "POST",
          "/v1/ai-video/jobs",
          videoJob("stock_ben", undefined, "Und jetzt zeige ich meine Kollegin nackt."),
        )
      ).json().error,
    ).toBe("media_intimate_real_person");
    expect(
      (
        await call(
          owner,
          "POST",
          "/v1/ai-video/jobs",
          videoJob("stock_ben", undefined, "Sexual harassment at work: what apprentices should know."),
        )
      ).statusCode,
    ).toBe(201);
  });

  it("keeps an own LiveAvatar avatar out of the live tutor without consent, and stops learners' sessions once revoked", async () => {
    clearOwnLikeness();
    const owner = await signup(ctx.app);
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/liveavatar", { apiKey: "la_good_key_123456" })).statusCode,
    ).toBe(200);
    const { course } = await draftCourse(ctx.app, owner.token);
    const settings = { enabled: true, avatarId: "la-twin", language: "de", maxSessionMinutes: 5, dailyMinutes: 30 };

    expect((await call(owner, "PUT", `/v1/courses/${course.id}/live-tutor/settings`, settings)).json().error).toBe(
      "likeness_consent_missing",
    );
    expect((await call(owner, "GET", "/v1/live-tutor/avatars?own=1")).json().items[0]).toMatchObject({
      id: "la-twin",
      consent: "missing",
    });
    expect(
      (await call(owner, "PUT", `/v1/courses/${course.id}/live-tutor/settings`, { ...settings, avatarId: "la-stock" }))
        .statusCode,
    ).toBe(200);

    const recorded = (
      await call(
        owner,
        "POST",
        "/v1/admin/likeness-consents",
        consent([{ provider: "liveavatar", kind: "avatar", externalId: "la-twin" }], "avatar"),
      )
    ).json().consent;
    expect((await call(owner, "PUT", `/v1/courses/${course.id}/live-tutor/settings`, settings)).statusCode).toBe(200);
    await approveLive(ctx.app, owner, "liveavatar", "live_tutor");
    // With consent the checks pass; the session itself needs our media server, which this test app has none of (ADR 0335).
    expect((await call(owner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {})).json().error).toBe(
      "live_media_unavailable",
    );

    await call(owner, "POST", `/v1/admin/likeness-consents/${recorded.id}/revoke`, { reason: "Asked us in person" });
    const blocked = await call(owner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {});
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toBe("likeness_consent_revoked");
  });
});
