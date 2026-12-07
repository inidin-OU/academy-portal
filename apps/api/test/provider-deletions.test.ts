// Deletion at the providers (ADR 0315): AI videos, dubbings and own avatars at HeyGen and Synthesia, and videos of a
// person who revoked. One part of the provider deletion tests; organisations after leaving are in
// provider-deletions-organisations.test.ts.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, ProviderDeletionView } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { ProviderDeletionRunner } from "../src/integrations/provider-deletions.js";
import { mistralOwnVoice } from "../src/ai/audio.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

/** What reached the fake providers: method, path and the key it came with. */
const seen: { method: string; url: string; key: string | undefined }[] = [];
/** HeyGen fails the next deletions of a video with 503 this many times. */
let failDeletes = 0;

/** HeyGen v3, Synthesia v2 and LiveAvatar on one fake server. */
function fakeProviders(): Server {
  return createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const url = req.url!;
      seen.push({
        method: req.method!,
        url,
        key: (req.headers["x-api-key"] ?? req.headers.authorization) as string | undefined,
      });
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (url === "/v3/users/me") return json(200, { data: { name: "Erste-Hilfe GmbH" } });
      if (url === "/v3/webhooks/endpoints") return json(200, { data: { endpoint_id: "wh_1", secret: "hg_secret" } });
      if (req.method === "DELETE" && url.startsWith("/v3/videos/")) {
        if (failDeletes > 0) {
          failDeletes--;
          return json(503, { error: { message: "busy" } });
        }
        return json(200, { data: { id: url.split("/").pop(), deleted: true } });
      }
      if (req.method === "DELETE" && url.startsWith("/v3/")) return json(200, { data: { id: url.split("/").pop() } });
      if (url.startsWith("/v2/videos") && req.method === "GET") return json(200, { videos: [] });
      if (url === "/v2/webhooks") return json(200, { id: "swh_1", secret: "sy_secret" });
      if (req.method === "DELETE" && url.startsWith("/v2/videos/")) {
        res.writeHead(204);
        return res.end();
      }
      json(404, { error: "not found" });
    });
  });
}

let server: Server;
let ctx: TestContext;
let deletions: ProviderDeletionRunner;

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
  ctx = await createTestApp({ aiVideo });
  const config = { ...loadConfig(), logLevel: "silent" as const, aiVideo };
  deletions = new ProviderDeletionRunner({
    sql: ctx.services.sql,
    keyring: ctx.services.keyring,
    config,
    log: { info: () => {}, error: () => {} },
  });
}, 60_000);
afterAll(async () => {
  await ctx.close();
  server.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

/** A finished library video, as an AI video job (or an upload, without `job`) leaves it. */
async function libraryVideo(
  owner: AuthResponse,
  opts: {
    provider?: "heygen" | "synthesia";
    job?: { kind: string; externalIds: string[]; request: object; state?: object };
    learningObjectId?: string;
    title?: string;
  } = {},
) {
  const tenantId = owner.user.tenantId;
  const [v] = await ctx.services.sql<{ id: string }[]>`
    insert into video_assets (tenant_id, learning_object_id, original_filename, content_type, size_bytes, language, created_by, title, kind, status, ai_provider, source_key, hls_key)
    values (${tenantId}, ${opts.learningObjectId ?? null}, 'clip.mp4', 'video/mp4', 1000, 'en', ${owner.user.id}, ${opts.title ?? "Begrüßung"}, 'video', 'ready',
      ${opts.job ? (opts.provider ?? "heygen") : null}, ${`videos/${tenantId}/x/source`}, ${`videos/${tenantId}/x/hls/master.m3u8`})
    returning id`;
  if (opts.job) {
    await ctx.services.sql`
      insert into avatar_jobs (tenant_id, provider, kind, title, request, status, external_ids, video_asset_ids, state, created_by)
      values (${tenantId}, ${opts.provider ?? "heygen"}, ${opts.job.kind}, 'Begrüßung', ${ctx.services.sql.json({ ...opts.job.request, provider: opts.provider ?? "heygen", kind: opts.job.kind } as never)}, 'done',
        ${ctx.services.sql.array(opts.job.externalIds)}, ${ctx.services.sql.array([v!.id])}::uuid[], ${ctx.services.sql.json((opts.job.state ?? {}) as never)}, ${owner.user.id})`;
  }
  if (opts.learningObjectId)
    await ctx.services
      .sql`update learning_objects set content = jsonb_build_object('videoAssetId', ${v!.id}::text) where id = ${opts.learningObjectId}`;
  return v!.id;
}

const heygenVideoJob = (avatarId: string, videoId: string, state?: object) => ({
  kind: "video",
  externalIds: [videoId],
  request: {
    title: "Begrüßung",
    aspectRatio: "16:9",
    resolution: "1080p",
    burnCaptions: false,
    scenes: [{ avatarId, script: "Willkommen." }],
  },
  state,
});

const consent = (items: { provider: string; kind: string; externalId: string; label?: string }[], covers = "both") => ({
  subjectName: "Anna Muster",
  subjectEmail: "anna@example.test",
  covers,
  scope: "Training videos of the organisation, until the end of 2027.",
  givenOn: "2026-11-02",
  confirmed: true,
  items,
});

/**
 * Deleting moves to the trash (ADR 0325): the copies at the providers are queued only when it is
 * deleted for good. Empties the organisation's trash as its administrator does with "Delete now".
 */
async function emptyTrash(admin: AuthResponse) {
  const { items } = (await call(admin, "GET", "/v1/admin/trash")).json<{ items: { id: string }[] }>();
  for (const item of items) expect((await call(admin, "DELETE", `/v1/trash/${item.id}`)).statusCode).toBe(200);
}

async function drainDeletions() {
  while (await deletions.processNext());
}

describe("deletion at the providers (ADR 0315)", () => {
  it("deletes an AI video at HeyGen with the organisation's key, retried after a failure, with the files the job uploaded", async () => {
    const owner = await signup(ctx.app);
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg-key-of-the-org" })).statusCode,
    ).toBe(200);
    const id = await libraryVideo(owner, {
      job: heygenVideoJob("stock_ben", "hv_del_1", { uploadedAssets: ["asset_1"] }),
    });

    const deleted = await call(owner, "DELETE", `/v1/videos/${id}`);
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ atProviders: [{ provider: "heygen", status: "queued" }] });
    // In the trash nothing is queued yet: a restore gets everything back.
    expect((await call(owner, "GET", "/v1/admin/provider-deletions")).json().deletions).toEqual([]);
    await emptyTrash(owner);

    // The first try meets an outage: it stays in the queue for later.
    failDeletes = 1;
    await drainDeletions();
    let list = (await call(owner, "GET", "/v1/admin/provider-deletions")).json<{ deletions: ProviderDeletionView[] }>()
      .deletions;
    const video = () => list.find((d) => d.kind === "video")!;
    expect(video()).toMatchObject({
      provider: "heygen",
      externalId: "hv_del_1",
      status: "queued",
      attempts: 1,
      reason: "video_deleted",
    });
    expect(video().error).toContain("busy");
    expect(list.find((d) => d.kind === "asset")).toMatchObject({ externalId: "asset_1", status: "done" });

    // Its pause over, it is tried again and done.
    await ctx.services.sql`update provider_deletions set run_after = now() where tenant_id = ${owner.user.tenantId}`;
    await drainDeletions();
    list = (await call(owner, "GET", "/v1/admin/provider-deletions")).json<{ deletions: ProviderDeletionView[] }>()
      .deletions;
    expect(video()).toMatchObject({ status: "done", attempts: 2, error: null });
    const calls = seen.filter((s) => s.method === "DELETE" && s.url === "/v3/videos/hv_del_1");
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.key === "hg-key-of-the-org")).toBe(true);
    expect(
      seen.some((s) => s.method === "DELETE" && s.url === "/v3/assets/asset_1" && s.key === "hg-key-of-the-org"),
    ).toBe(true);
  });

  it("gives up without a key and shows it to the admin, who can try again", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner as AuthResponse & { slug: string }, "trainer");
    expect((await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg-key-2" })).statusCode).toBe(200);
    const id = await libraryVideo(owner, { job: heygenVideoJob("stock_ben", "hv_del_2") });
    expect((await call(trainer, "DELETE", `/v1/videos/${id}`)).statusCode).toBe(200);
    await emptyTrash(owner);
    await ctx.services
      .sql`delete from integration_settings where tenant_id = ${owner.user.tenantId} and provider = 'heygen'`;
    await drainDeletions();
    const [failed] = (await call(owner, "GET", "/v1/admin/provider-deletions")).json<{
      deletions: ProviderDeletionView[];
    }>().deletions;
    expect(failed).toMatchObject({ status: "failed", externalId: "hv_del_2" });
    // A code the admin page puts into words, not an English sentence.
    expect(failed!.error).toBe("not_connected");
    // Only admins see the list.
    expect((await call(trainer, "GET", "/v1/admin/provider-deletions")).statusCode).toBe(403);
    const again = await call(owner, "POST", `/v1/admin/provider-deletions/${failed!.id}/retry`);
    expect(again.json().deletions[0]).toMatchObject({ status: "queued", attempts: 0 });
    expect((await call(owner, "POST", `/v1/admin/provider-deletions/${failed!.id}/retry`)).json().error).toBe(
      "not_failed",
    );
  });

  it("says when a provider can't delete through its API: Synthesia keeps a dubbing", async () => {
    const owner = await signup(ctx.app);
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/synthesia", { apiKey: "sy_good_key_123456" })).statusCode,
    ).toBe(200);
    const source = await libraryVideo(owner);
    const dub = await libraryVideo(owner, {
      provider: "synthesia",
      job: {
        kind: "dubbing",
        externalIds: ["dub_1"],
        request: { title: "Dub", videoAssetId: source, languages: ["de"], lipsync: false },
      },
    });
    const res = await call(owner, "DELETE", `/v1/videos/${dub}`);
    expect(res.json()).toEqual({ atProviders: [{ provider: "synthesia", status: "not_supported" }] });
    await emptyTrash(owner);
    const [row] = (await call(owner, "GET", "/v1/admin/provider-deletions")).json<{
      deletions: ProviderDeletionView[];
    }>().deletions;
    expect(row).toMatchObject({ provider: "synthesia", kind: "dubbing", status: "not_supported" });
    await drainDeletions();
    expect(seen.some((s) => s.url.includes("dub_1"))).toBe(false);

    // A Synthesia video goes there.
    const made = await libraryVideo(owner, {
      provider: "synthesia",
      job: {
        kind: "video",
        externalIds: ["sv_1"],
        request: {
          title: "V",
          aspectRatio: "16:9",
          test: true,
          scenes: [{ avatarId: "anna_costume1_cameraA", script: "Hallo." }],
        },
      },
    });
    expect((await call(owner, "DELETE", `/v1/videos/${made}`)).json()).toEqual({
      atProviders: [{ provider: "synthesia", status: "queued" }],
    });
    await emptyTrash(owner);
    await drainDeletions();
    expect(
      seen.some((s) => s.method === "DELETE" && s.url === "/v2/videos/sv_1" && s.key === "sy_good_key_123456"),
    ).toBe(true);
  });

  it("deletes an own avatar at HeyGen from the register, and tells that Synthesia can't", async () => {
    const owner = await signup(ctx.app);
    expect((await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg-key-3" })).statusCode).toBe(200);
    expect(
      (
        await call(
          owner,
          "POST",
          "/v1/admin/likeness-consents",
          consent([
            { provider: "heygen", kind: "avatar", externalId: "twin_anna" },
            { provider: "synthesia", kind: "avatar", externalId: "anna_custom" },
          ]),
        )
      ).statusCode,
    ).toBe(201);
    const hg = await call(owner, "POST", "/v1/admin/likeness-consents/delete-at-provider", {
      provider: "heygen",
      kind: "avatar",
      externalId: "twin_anna",
    });
    expect(hg.json()).toEqual({ atProviders: [{ provider: "heygen", status: "queued" }] });
    const sy = await call(owner, "POST", "/v1/admin/likeness-consents/delete-at-provider", {
      provider: "synthesia",
      kind: "avatar",
      externalId: "anna_custom",
    });
    expect(sy.json()).toEqual({ atProviders: [{ provider: "synthesia", status: "not_supported" }] });
    expect(
      (
        await call(owner, "POST", "/v1/admin/likeness-consents/delete-at-provider", {
          provider: "heygen",
          kind: "avatar",
          externalId: "not_in_register",
        })
      ).statusCode,
    ).toBe(404);
    await drainDeletions();
    expect(
      seen.some((s) => s.method === "DELETE" && s.url === "/v3/avatars/looks/twin_anna" && s.key === "hg-key-3"),
    ).toBe(true);
  });
});

describe("videos of a person who revoked, and re-voicing (ADR 0315)", () => {
  it("hides a video showing a revoked avatar from learners, not from the organisation's admins", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner as AuthResponse & { slug: string }, "student");
    const { course, lo } = await draftCourse(ctx.app, owner.token);
    const recorded = await call(
      owner,
      "POST",
      "/v1/admin/likeness-consents",
      consent([{ provider: "heygen", kind: "avatar", externalId: "twin_anna" }], "avatar"),
    );
    const id = await libraryVideo(owner, { job: heygenVideoJob("twin_anna", "hv_anna"), learningObjectId: lo.id });
    // Its translation shows her too.
    const translated = await libraryVideo(owner, {
      job: {
        kind: "translation",
        externalIds: ["tr_1"],
        request: { title: "T", videoAssetId: id, languages: ["German"], mode: "speed" },
      },
    });
    expect((await call(owner, "POST", `/v1/courses/${course.id}/publish`)).statusCode).toBe(200);
    await call(learner, "POST", `/v1/courses/${course.id}/enroll`);
    expect((await call(learner, "GET", `/v1/videos/${id}`)).statusCode).toBe(200);

    const revoked = await call(owner, "POST", `/v1/admin/likeness-consents/${recorded.json().consent.id}/revoke`, {
      reason: "E-mail from the person on 10.11.2026",
    });
    expect(revoked.json().videosHidden).toBe(2);
    expect((await call(learner, "GET", `/v1/videos/${id}`)).statusCode).toBe(404);
    const forAdmin = await call(owner, "GET", `/v1/videos/${id}`);
    expect(forAdmin.statusCode).toBe(200);
    expect(forAdmin.json().video?.likenessRevokedAt ?? forAdmin.json().likenessRevokedAt).toBeTruthy();
    const library = (await call(owner, "GET", "/v1/videos")).json().videos as {
      id: string;
      likenessRevokedAt: string | null;
    }[];
    expect(
      library
        .filter((v) => v.likenessRevokedAt)
        .map((v) => v.id)
        .sort(),
    ).toEqual([id, translated].sort());
  });

  it("refuses a translation or dubbing without the consent of the voice, and lets it run with one", async () => {
    const owner = await signup(ctx.app);
    expect((await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg-key-4" })).statusCode).toBe(200);
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/synthesia", { apiKey: "sy_good_key_444444" })).statusCode,
    ).toBe(200);
    const recording = await libraryVideo(owner, { title: "Vortrag von Anna" });
    const translate = {
      kind: "translation",
      provider: "heygen",
      title: "Vortrag (DE)",
      videoAssetId: recording,
      languages: ["German"],
    };
    const dub = {
      kind: "dubbing",
      provider: "synthesia",
      title: "Vortrag (FR)",
      videoAssetId: recording,
      languages: ["fr"],
    };
    expect((await call(owner, "POST", "/v1/ai-video/jobs", translate)).json().error).toBe(
      "likeness_speaker_consent_missing",
    );
    expect((await call(owner, "POST", "/v1/ai-video/jobs", dub)).json().error).toBe("likeness_speaker_consent_missing");

    const given = await call(
      owner,
      "POST",
      "/v1/admin/likeness-consents",
      consent([{ provider: "library", kind: "voice", externalId: recording, label: "Vortrag von Anna" }], "voice"),
    );
    expect(given.statusCode).toBe(201);
    expect((await call(owner, "POST", "/v1/ai-video/jobs", translate)).statusCode).toBe(201);

    await call(owner, "POST", `/v1/admin/likeness-consents/${given.json().consent.id}/revoke`, {
      reason: "She withdrew it by e-mail.",
    });
    expect((await call(owner, "POST", "/v1/ai-video/jobs", dub)).json().error).toBe("likeness_consent_revoked");

    // An AI video whose avatar's person revoked can't be re-voiced either.
    const twin = await call(
      owner,
      "POST",
      "/v1/admin/likeness-consents",
      consent([{ provider: "heygen", kind: "avatar", externalId: "twin_ben" }], "avatar"),
    );
    const ai = await libraryVideo(owner, { job: heygenVideoJob("twin_ben", "hv_ben") });
    await call(owner, "POST", `/v1/admin/likeness-consents/${twin.json().consent.id}/revoke`, { reason: "Withdrawn." });
    expect((await call(owner, "POST", "/v1/ai-video/jobs", { ...translate, videoAssetId: ai })).json().error).toBe(
      "likeness_consent_revoked",
    );
  });

  it("takes Mistral's saved voices into the register, as voices only", async () => {
    const owner = await signup(ctx.app);
    const ok = await call(
      owner,
      "POST",
      "/v1/admin/likeness-consents",
      consent([{ provider: "mistral", kind: "voice", externalId: "6f1c2d3e-voice", label: "Annas Stimme" }], "voice"),
    );
    expect(ok.statusCode).toBe(201);
    expect(ok.json().consent.items).toEqual([
      { provider: "mistral", kind: "voice", externalId: "6f1c2d3e-voice", label: "Annas Stimme" },
    ]);
    expect(
      (
        await call(
          owner,
          "POST",
          "/v1/admin/likeness-consents",
          consent([{ provider: "mistral", kind: "avatar", externalId: "x" }]),
        )
      ).statusCode,
    ).toBe(400);
    // Which Mistral voices are saved ones: no slug, a custom type.
    expect(mistralOwnVoice({ type: "custom" })).toBe(true);
    expect(mistralOwnVoice({ slug: "voice_481", type: "preset" })).toBe(false);
    expect(mistralOwnVoice({})).toBe(false);
  });
});
