import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MascotResponse, OrganisationProfileView } from "@academy/contracts";
import { bearer, createTestApp, platformAccountSession, signup, type TestContext } from "./helpers.js";
import { forgetMascot } from "../src/mascot/mascot.js";

/**
 * The mascot as an operator setting with slots (ADR 0365): the admin console uploads a set into
 * platform_mascot and platform_mascot_files; the portal shows it to signed-in people only, and an
 * organisation may choose the neutral figure for its people.
 */
let ctx: TestContext;
const sql = () => ctx.services.sql;

const WEBP = Buffer.from("524946461a000000574542505650384c0d0000002f00000010071011118888fe0700", "hex");
const WEBM = Buffer.from("1a45dfa39f4282847765626d4287810242858102", "hex");
const VERSION = "t1";

const manifest = {
  name: "Testy",
  pronunciation: "Testee",
  stillScale: 0.9,
  stills: {
    "emoji.smile": { alt: { en: "Testy smiles.", de: "Testy lächelt." }, files: { "256": "emoji.smile.256.webp" } },
    portrait: {
      alt: { en: "Testy, the AI learning assistant" },
      files: { "64": "portrait.64.webp", "256": "portrait.256.webp" },
    },
    // A name that doesn't fit the pattern is never turned into an address.
    "emoji.bad": { alt: { en: "x" }, files: { "256": "../secret.svg" } },
  },
  speech: [
    {
      variant: "nod",
      durationMs: 600,
      frames: [
        { ms: 300, mouth: 1 },
        { ms: 300, mouth: 3 },
      ],
      files: { "192": { webm: "speech.nod.192.webm", sprite: "speech.nod.192.sprite.webp", columns: 2, rows: 1 } },
    },
  ],
};

async function uploadSet() {
  await sql()`delete from platform_mascot_files`;
  await sql()`delete from platform_mascot`;
  await sql()`insert into platform_mascot (name, spoken_name, manifest, version) values ('Testy', 'Testee', ${sql().json(manifest)}, ${VERSION})`;
  for (const [name, type, bytes] of [
    ["emoji.smile.256.webp", "image/webp", WEBP],
    ["portrait.64.webp", "image/webp", WEBP],
    ["portrait.256.webp", "image/webp", WEBP],
    ["speech.nod.192.webm", "video/webm", WEBM],
    ["speech.nod.192.sprite.webp", "image/webp", WEBP],
  ] as const) {
    await sql()`insert into platform_mascot_files (version, name, content_type, bytes, sha256, byte_size)
      values (${VERSION}, ${name}, ${type}, ${bytes}, ${"0".repeat(64)}, ${bytes.length})`;
  }
  forgetMascot(sql());
}

beforeAll(async () => {
  ctx = await createTestApp();
  await sql()`delete from platform_mascot_files`;
  await sql()`delete from platform_mascot`;
  forgetMascot(sql());
});
afterAll(async () => {
  await sql()`delete from platform_mascot_files`;
  await sql()`delete from platform_mascot`;
  await ctx.close();
});

const mascotOf = async (token: string, query = "") => {
  const res = await ctx.app.inject({ method: "GET", url: `/v1/mascot${query}`, headers: bearer(token) });
  expect(res.statusCode).toBe(200);
  return (res.json() as MascotResponse).mascot;
};

describe("the mascot (ADR 0365)", () => {
  it("needs signing in, for the view and for every file", async () => {
    await uploadSet();
    for (const url of ["/v1/mascot", `/v1/mascot/files/${VERSION}/emoji.smile.256.webp`]) {
      expect((await ctx.app.inject({ method: "GET", url })).statusCode, url).toBe(401);
    }
  });

  it("is null while no set is live", async () => {
    await sql()`delete from platform_mascot_files`;
    await sql()`delete from platform_mascot`;
    forgetMascot(sql());
    const owner = await signup(ctx.app);
    expect(await mascotOf(owner.token)).toBeNull();
  });

  it("shows the live set: name, spoken name, stills by slot in the person's language, speech loops", async () => {
    await uploadSet();
    const owner = await signup(ctx.app);
    const view = (await mascotOf(owner.token, "?lang=de"))!;
    expect(view).toMatchObject({ name: "Testy", spokenName: "Testee", version: VERSION, stillScale: 0.9 });
    expect(view.stills["emoji.smile"]).toEqual({
      url: `/v1/mascot/files/${VERSION}/emoji.smile.256.webp`,
      alt: "Testy lächelt.",
      sizes: { "256": `/v1/mascot/files/${VERSION}/emoji.smile.256.webp` },
    });
    // English when the language has none; the largest size is the url.
    expect(view.stills.portrait).toMatchObject({
      url: `/v1/mascot/files/${VERSION}/portrait.256.webp`,
      alt: "Testy, the AI learning assistant",
    });
    expect(Object.keys(view.stills.portrait!.sizes).sort()).toEqual(["256", "64"]);
    expect(view.stills["emoji.bad"]).toBeUndefined();
    expect(view.speech).toEqual([
      {
        variant: "nod",
        size: 192,
        webm: `/v1/mascot/files/${VERSION}/speech.nod.192.webm`,
        sprite: `/v1/mascot/files/${VERSION}/speech.nod.192.sprite.webp`,
        columns: 2,
        rows: 1,
        frames: [
          [300, 1],
          [300, 3],
        ],
      },
    ]);
  });

  it("serves the files with their type, nosniff and a long cache; anything else is not found", async () => {
    await uploadSet();
    const owner = await signup(ctx.app);
    const still = await ctx.app.inject({
      method: "GET",
      url: `/v1/mascot/files/${VERSION}/emoji.smile.256.webp`,
      headers: bearer(owner.token),
    });
    expect(still.statusCode).toBe(200);
    expect(still.headers["content-type"]).toBe("image/webp");
    expect(still.headers["x-content-type-options"]).toBe("nosniff");
    expect(still.headers["cache-control"]).toMatch(/immutable/);
    expect(still.rawPayload.equals(WEBP)).toBe(true);
    const video = await ctx.app.inject({
      method: "GET",
      url: `/v1/mascot/files/${VERSION}/speech.nod.192.webm`,
      headers: bearer(owner.token),
    });
    expect(video.headers["content-type"]).toBe("video/webm");
    for (const url of [
      `/v1/mascot/files/${VERSION}/emoji.sad.256.webp`,
      `/v1/mascot/files/old/emoji.smile.256.webp`,
      `/v1/mascot/files/${VERSION}/x.svg`,
      `/v1/mascot/files/${VERSION}/..%2Fsecret.webp`,
    ]) {
      expect((await ctx.app.inject({ method: "GET", url, headers: bearer(owner.token) })).statusCode, url).toBe(404);
    }
  });

  it("serves the files with the media cookie of a signed-in browser too", async () => {
    await uploadSet();
    const owner = await signup(ctx.app);
    const session = await ctx.app.inject({ method: "POST", url: "/v1/media-session", headers: bearer(owner.token) });
    const cookies = [session.headers["set-cookie"] ?? []].flat();
    const mine = cookies.find((c) => c.includes("Path=/v1/mascot/files/"))!;
    expect(mine).toBeDefined();
    const res = await ctx.app.inject({
      method: "GET",
      url: `/v1/mascot/files/${VERSION}/portrait.64.webp`,
      headers: { cookie: mine.split(";")[0]! },
    });
    expect(res.statusCode).toBe(200);
  });

  it("gives an organisation that chose the neutral figure none, with an audit entry; free learners keep the operator's", async () => {
    await uploadSet();
    const owner = await signup(ctx.app);
    const before = await ctx.app.inject({ method: "GET", url: "/v1/admin/organisation", headers: bearer(owner.token) });
    expect((before.json() as OrganisationProfileView).mascot).toBe("operator");
    const res = await ctx.app.inject({
      method: "PATCH",
      url: "/v1/admin/organisation",
      headers: bearer(owner.token),
      payload: { mascot: "neutral" },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as OrganisationProfileView).mascot).toBe("neutral");
    expect(await mascotOf(owner.token)).toBeNull();
    const [entry] = await sql()<{ details: { from: string; to: string } }[]>`
      select details from audit_log where tenant_id = ${owner.user.tenantId!} and action = 'organisation.mascot_changed'`;
    expect(entry?.details).toEqual({ from: "operator", to: "neutral" });
    expect(
      (
        await ctx.app.inject({
          method: "PATCH",
          url: "/v1/admin/organisation",
          headers: bearer(owner.token),
          payload: { mascot: "silly" },
        })
      ).statusCode,
    ).toBe(400);

    const learner = await platformAccountSession(ctx);
    expect((await mascotOf(learner.token))?.name).toBe("Testy");
  });
});
