// Organisations' own mascot (ADR 0370): its slots and processing, whose mascot people see, its files, who changes it
// and uploading it with the console's processing. The pictures, speech loops and helpers are in mascot-own-fixtures.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { mascotSlots, mascotSpeechVariants, type OrganisationMascotView } from "@academy/contracts";
import { addUser, bearer, createTestApp, platformAccountSession, signup, type TestContext } from "./helpers.js";
import { forgetMascot, mascotPersona, sayName } from "../src/mascot/mascot.js";
import { SLOTS, SPEECH_VARIANTS } from "../src/mascot/slots.js";
import { checkPicture, PictureError } from "../src/mascot/images.js";
import { Persona, speechFrames, webmVideo } from "../src/mascot/own-set.js";
import { spokenAiNotice } from "../src/ai/spoken-notice.js";
import { forgetOperator } from "../src/operator/operator.js";
import { picture, svg, bombPng, webmFile, timing, tenantOf, claimsOf, mascotFixtures } from "./mascot-own-fixtures.js";

// Every upload here re-encodes pictures with sharp; on a busy CI runner a test takes longer than
// the default 15 s (PR 163's first run timed out here), so this file gets more time.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

/**
 * Organisations' own mascot (ADR 0370): a third choice beside the operator's and the neutral figure,
 * on plans with the feature `own_mascot`, uploaded by the organisation's global administrators with
 * the console's processing, served to its own members only, and never mixed with the operator's.
 * Names here are placeholders: the repository never holds a real figure's name.
 */

let ctx: TestContext;
const { sql, operatorSet, call, raw, mascotOf, orgView, plan, withOwnSet } = mascotFixtures(() => ctx);

let published: { key: string; published: boolean }[] = [];
beforeAll(async () => {
  ctx = await createTestApp();
  published = await sql()<{ key: string; published: boolean }[]>`select key, published from pricing_plans`;
  await operatorSet();
}, 120_000);
afterAll(async () => {
  for (const p of published) await sql()`update pricing_plans set published = ${p.published} where key = ${p.key}`;
  await sql()`delete from platform_mascot_files`;
  await sql()`delete from platform_mascot`;
  forgetMascot(sql());
  await ctx.close();
});

describe("the slots and the processing, kept in step with the console (ADR 0370)", () => {
  it("knows exactly the contract's slots and speech loops", () => {
    expect(SLOTS.map((s) => s.key)).toEqual([...mascotSlots]);
    expect([...SPEECH_VARIANTS]).toEqual([...mascotSpeechVariants]);
  });

  it("takes PNG, WebP and JPEG by their bytes, and refuses SVG, other files and too many pixels", async () => {
    expect((await checkPicture(await picture("jpeg", 10, 10))).type).toBe("jpeg");
    const refused = async (b: Buffer) =>
      checkPicture(b).then(
        () => "taken",
        (err: unknown) => (err instanceof PictureError ? err.message : "crash"),
      );
    expect(await refused(svg)).toMatch(/SVG/);
    expect(await refused(Buffer.from("  <!doctype html><html></html>"))).toMatch(/SVG|markup/);
    expect(await refused(Buffer.from("GIF89a................"))).toMatch(/PNG, WebP or JPEG/);
    expect(await refused(bombPng)).toMatch(/4096|can't be read/);
    expect(await refused(await picture("png", 4100, 8))).toMatch(/4096/);
    expect(
      await refused(
        Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]),
      ),
    ).toMatch(/can't be read/);
  });

  it("reads a speech loop's timing and a WebM's track, and keeps the About text plain", () => {
    expect(speechFrames(timing(2))).toEqual([
      { ms: 100, mouth: 1 },
      { ms: 101, mouth: 2 },
    ]);
    expect(() => speechFrames({ frames: [] })).toThrow();
    expect(webmVideo(webmFile("V_VP9", 64, 64))).toEqual({ codec: "V_VP9", width: 64, height: 64 });
    expect(Persona.safeParse({ about: { en: "A calm fox from the north." } }).success).toBe(true);
    for (const bad of [
      "Visit https://x.test",
      "see www.example.org",
      "go to example.com",
      "<b>bold</b>",
      "[a](b)",
      "bell\u0007",
    ]) {
      expect(Persona.safeParse({ about: { en: bad } }).success, bad).toBe(false);
    }
    expect(Persona.safeParse({ about: { en: "x".repeat(2001) } }).success).toBe(false);
  });

  it("is on for the two higher plans and off for Free and the entry plan by default", async () => {
    const rows = await sql()<
      { key: string; features: string[] }[]
    >`select key, features from pricing_plans order by position`;
    expect(Object.fromEntries(rows.map((r) => [r.key, r.features]))).toEqual({
      free: [],
      pro: [],
      business: ["own_mascot"],
      enterprise: ["own_mascot"],
    });
  });
});

describe("whose mascot people see (ADR 0370)", () => {
  it("shows the own set only with the choice, the feature and a live set; otherwise the operator's, or none for neutral", async () => {
    const org = await signup(ctx.app);
    const learner = await addUser(ctx.app, org, "student");
    await plan(org, "business");
    // No set yet: "own" falls back on the operator's.
    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "own" })).statusCode).toBe(200);
    expect((await mascotOf(learner))?.name).toBe("Opy");
    expect((await orgView(org)).fallback).toBe("no_set");

    await withOwnSet(org);
    const own = (await mascotOf(learner))!;
    expect(own).toMatchObject({ owner: "organisation", name: "Owny", spokenName: "Owny" + "ee" });
    // One set only: the slot it lacks is not filled with the operator's picture (the web falls back on the neutral figure).
    expect(Object.keys(own.stills)).toEqual(["emoji.smile"]);
    expect(own.stills["pose.hello"]).toBeUndefined();

    // The plan changed down: the operator's again at once, the set kept, the reason shown.
    await plan(org, "pro");
    expect((await mascotOf(learner))?.owner).toBe("operator");
    const view = await orgView(org);
    expect(view).toMatchObject({ choice: "own", shown: "operator", fallback: "plan", feature: false });
    expect(view.live?.slots).toEqual(["emoji.smile"]);
    // Unlike quotas, features hold for an unpublished plan too (the beta).
    await plan(org, "pro", false);
    expect((await mascotOf(learner))?.owner).toBe("operator");
    await plan(org, "business");

    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "operator" })).statusCode).toBe(
      200,
    );
    expect((await mascotOf(learner))?.name).toBe("Opy");
    expect((await call(org, "PATCH", "/v1/admin/organisation", { mascot: "neutral" })).statusCode).toBe(200);
    expect(await mascotOf(learner)).toBeNull();
  });

  it("gives free learners, sessions without an organisation and single instances the operator's", async () => {
    const org = await signup(ctx.app);
    await plan(org, "enterprise");
    await withOwnSet(org, "Firmy");
    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "own" })).statusCode).toBe(200);
    expect((await mascotOf(org))?.name).toBe("Firmy");
    const learner = await platformAccountSession(ctx);
    expect((await mascotOf(learner))?.name).toBe("Opy");

    await sql()`update platform_operator set operation_mode = 'single'`;
    forgetOperator(sql());
    try {
      expect((await mascotOf(org))?.name).toBe("Opy");
      expect((await call(org, "GET", "/v1/admin/organisation/mascot")).statusCode).toBe(409);
      expect((await call(org, "PATCH", "/v1/admin/organisation", { mascot: "neutral" })).json().error).toBe(
        "mascot_single_instance",
      );
      expect(
        (await call(org, "PUT", "/v1/admin/organisation/mascot", { name: "X", spokenName: "X" })).json().error,
      ).toBe("mascot_single_instance");
    } finally {
      await sql()`update platform_operator set operation_mode = 'saas'`;
      forgetOperator(sql());
    }
  });

  it("puts the own set's name, spoken name and About text into its people's prompts and spoken notice", async () => {
    const org = await signup(ctx.app);
    await plan(org, "business");
    await withOwnSet(org, "Lumo");
    const about = {
      en: "A small placeholder lamp from the test workshop.",
      de: "Eine kleine Platzhalterlampe aus der Testwerkstatt.",
    };
    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/persona", { about })).statusCode).toBe(200);
    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "own" })).statusCode).toBe(200);
    const persona = await mascotPersona(sql(), claimsOf(org), "de");
    expect(persona).toEqual({ name: "Lumo", spokenName: "Lumoee", about: about.de });
    expect(spokenAiNotice("en", { name: persona!.name, product: "Test Academy" })).toBe(
      "Hello, I'm Lumo, the AI learning assistant of Test Academy.",
    );
    expect(sayName("Hello, I'm Lumo.", persona)).toBe("Hello, I'm Lumoee.");
    // Back on the operator's: its persona.
    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "operator" })).statusCode).toBe(
      200,
    );
    expect((await mascotPersona(sql(), claimsOf(org), "en"))?.about).toBe("The operator's placeholder figure.");
  });
});

describe("the own set's files (ADR 0370)", () => {
  it("are served to the organisation's members only: another organisation's address is not found", async () => {
    const org = await signup(ctx.app);
    await plan(org, "business");
    const view = await withOwnSet(org);
    const url = view.live!.preview.stills["emoji.smile"]!.url;
    expect(url).toMatch(new RegExp(`^/v1/mascot/files/${view.live!.version}/emoji\\.smile\\.256\\.webp$`));
    const member = await addUser(ctx.app, org, "student");
    const mine = await ctx.app.inject({ method: "GET", url, headers: bearer(member.token) });
    expect(mine.statusCode).toBe(200);
    expect(mine.headers["content-type"]).toBe("image/webp");
    expect(mine.headers["x-content-type-options"]).toBe("nosniff");
    expect((await sharp(mine.rawPayload).metadata()).width).toBe(256);

    const other = await signup(ctx.app);
    expect((await ctx.app.inject({ method: "GET", url, headers: bearer(other.token) })).statusCode).toBe(404);
    expect(
      (await ctx.app.inject({ method: "GET", url, headers: bearer((await platformAccountSession(ctx)).token) }))
        .statusCode,
    ).toBe(404);
    expect((await ctx.app.inject({ method: "GET", url })).statusCode).toBe(401);
    // The operator's files stay everyone's.
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: "/v1/mascot/files/op1/pose.hello.256.webp",
          headers: bearer(other.token),
        })
      ).statusCode,
    ).toBe(200);
  });
});

describe("who changes the own set (ADR 0370)", () => {
  it("is read by the organisation's administrators and changed by its global administrators only", async () => {
    const org = await signup(ctx.app);
    await plan(org, "business");
    const admin = await addUser(ctx.app, org, "org_admin");
    const learner = await addUser(ctx.app, org, "student");
    expect((await call(learner, "GET", "/v1/admin/organisation/mascot")).statusCode).toBe(403);
    expect((await orgView(admin)).canEdit).toBe(false);
    expect((await orgView(org)).canEdit).toBe(true);
    for (const [method, url, payload] of [
      ["PUT", "/v1/admin/organisation/mascot", { name: "X", spokenName: "X" }],
      ["PUT", "/v1/admin/organisation/mascot/persona", { about: { en: "x" } }],
      ["POST", "/v1/admin/organisation/mascot/draft", { rights: true }],
      ["DELETE", "/v1/admin/organisation/mascot", undefined],
    ] as const) {
      expect((await call(admin, method, url, payload)).statusCode, `${method} ${url}`).toBe(403);
    }
    expect(
      (await raw(admin, "/v1/admin/organisation/mascot/slots/emoji.smile?rights=confirmed", await picture("png", 8, 8)))
        .statusCode,
    ).toBe(403);
    // An administrator chooses the operator's or the neutral figure, never the own set.
    expect((await call(admin, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "own" })).json().error).toBe(
      "global_admin_only",
    );
    expect((await call(admin, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "neutral" })).statusCode).toBe(
      200,
    );
    expect((await call(admin, "PATCH", "/v1/admin/organisation", { mascot: "own" })).statusCode).toBe(403);
  });

  it("can't be chosen or added to without the plan's feature; what is there can still be removed", async () => {
    const org = await signup(ctx.app);
    await plan(org, "business");
    await withOwnSet(org);
    await plan(org, "pro");
    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "own" })).json().error).toBe(
      "plan_feature_missing",
    );
    expect(
      (await call(org, "PUT", "/v1/admin/organisation/mascot", { name: "New", spokenName: "New" })).json().error,
    ).toBe("plan_feature_missing");
    expect(
      (
        await raw(org, "/v1/admin/organisation/mascot/slots/pose.hello?rights=confirmed", await picture("png", 8, 8))
      ).json().error,
    ).toBe("plan_feature_missing");
    const removed = await call(org, "DELETE", "/v1/admin/organisation/mascot/slots/emoji.smile");
    expect(removed.statusCode, removed.body).toBe(200);
    expect((await call(org, "DELETE", "/v1/admin/organisation/mascot")).statusCode).toBe(200);
    expect((await orgView(org)).set).toBeNull();
  });
});

describe("uploading the own set (ADR 0370, the console's processing)", () => {
  it("needs the rights confirmation, re-encodes every picture, keeps alt texts, and logs each change", async () => {
    const org = await signup(ctx.app);
    await plan(org, "business");
    expect(
      (
        await raw(org, "/v1/admin/organisation/mascot/slots/emoji.smile?rights=confirmed", await picture("png", 8, 8))
      ).json().error,
    ).toBe("mascot_none");
    expect(
      (await call(org, "PUT", "/v1/admin/organisation/mascot", { name: "Ny<a>", spokenName: "x" })).statusCode,
    ).toBe(400);
    expect(
      (await call(org, "PUT", "/v1/admin/organisation/mascot", { name: "Nyx", spokenName: "Nicks" })).statusCode,
    ).toBe(200);
    const png = await picture("png", 300, 200, 5);
    expect((await raw(org, "/v1/admin/organisation/mascot/slots/emoji.smile", png)).json().error).toBe(
      "mascot_rights_unconfirmed",
    );
    expect((await raw(org, "/v1/admin/organisation/mascot/slots/emoji.smile?rights=confirmed", svg)).json().error).toBe(
      "mascot_picture_invalid",
    );
    expect((await raw(org, "/v1/admin/organisation/mascot/slots/emoji.nope?rights=confirmed", png)).statusCode).toBe(
      404,
    );
    expect(
      (await raw(org, "/v1/admin/organisation/mascot/slots/emoji.smile?rights=confirmed", bombPng)).statusCode,
    ).toBe(400);

    const first = await raw(org, "/v1/admin/organisation/mascot/slots/emoji.smile?rights=confirmed", png);
    expect(first.statusCode, first.body).toBe(200);
    const v1 = first.json() as OrganisationMascotView;
    expect(v1.live?.alt["emoji.smile"]?.en).toBe("Nyx smiles.");
    expect(v1.set?.rightsAt).toEqual(expect.any(String));
    const [stored] = await sql()<{ bytes: Buffer; contentType: string }[]>`
      select bytes, content_type from tenant_mascot_files where tenant_id = ${tenantOf(org)} and version = ${v1.live!.version}`;
    expect(stored!.contentType).toBe("image/webp");
    expect(stored!.bytes.equals(png)).toBe(false);
    const meta = await sharp(stored!.bytes).metadata();
    expect([meta.format, meta.width, meta.height, meta.hasAlpha]).toEqual(["webp", 256, 256, true]);

    // A portrait gets its WebP sizes and the PNG copies for mails.
    const portrait = (
      await raw(org, "/v1/admin/organisation/mascot/slots/portrait?rights=confirmed", await picture("jpeg", 500, 500))
    ).json() as OrganisationMascotView;
    expect(Object.keys(portrait.live!.preview.stills.portrait!.sizes).sort()).toEqual(["256", "64"]);
    expect(portrait.live!.files).toBe(5);

    // At most 200 characters with the name in it: an emoji at the last place stays whole (fr), one more is
    // said, not cut.
    const full = "{name} " + "a".repeat(195) + "\u{1F600}";
    const alt = await call(org, "PUT", "/v1/admin/organisation/mascot/slots/emoji.smile/alt", {
      alt: { en: "{name} grins.", de: "{name} grinst.", fr: full },
    });
    expect(alt.json().live.alt["emoji.smile"]).toEqual({
      en: "Nyx grins.",
      de: "Nyx grinst.",
      fr: "Nyx " + "a".repeat(195) + "\u{1F600}",
    });
    const tooLong = await call(org, "PUT", "/v1/admin/organisation/mascot/slots/emoji.smile/alt", {
      alt: { en: "{name} grins.", fr: full + "!" },
    });
    expect([tooLong.statusCode, tooLong.json().error]).toEqual([400, "mascot_alt_too_long"]);
    expect(
      (await call(org, "PUT", "/v1/admin/organisation/mascot/slots/emoji.smile/alt", { alt: { de: "nur deutsch" } }))
        .statusCode,
    ).toBe(400);
    // Replacing keeps the alt texts.
    const again = (
      await raw(
        org,
        "/v1/admin/organisation/mascot/slots/emoji.smile?rights=confirmed",
        await picture("webp", 64, 64, 9),
      )
    ).json() as OrganisationMascotView;
    expect(again.live?.alt["emoji.smile"]?.en).toBe("Nyx grins.");
    // At most two versions are kept, and here only the live one.
    const [versions] = await sql()<
      { n: number }[]
    >`select count(distinct version)::int as n from tenant_mascot_files where tenant_id = ${tenantOf(org)}`;
    expect(versions!.n).toBe(1);

    const log = await sql()<{ action: string; details: Record<string, unknown> }[]>`
      select action, details from audit_log where tenant_id = ${tenantOf(org)} and action like 'organisation.mascot%' order by seq`;
    expect(log.map((e) => e.action)).toEqual([
      "organisation.mascot_names_saved",
      "organisation.mascot_slot_replaced",
      "organisation.mascot_slot_replaced",
      "organisation.mascot_alt_saved",
      "organisation.mascot_slot_replaced",
    ]);
    expect(log[1]!.details).toMatchObject({ slot: "emoji.smile", rightsConfirmed: true });
  });

  it("takes a speech loop's trio, refusing a WebM that isn't VP9", async () => {
    const org = await signup(ctx.app);
    await plan(org, "business");
    await withOwnSet(org);
    const sprite = (await picture("png", 128, 64)).toString("base64");
    const body = (codec: string, extra: object = { rights: true }) => ({
      timing: timing(2),
      webm: webmFile(codec, 64, 64).toString("base64"),
      sprite,
      ...extra,
    });
    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/speech/nod", body("V_VP9", {}))).json().error).toBe(
      "mascot_rights_unconfirmed",
    );
    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/speech/nod", body("V_VP8"))).json().error).toBe(
      "mascot_speech_invalid",
    );
    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/speech/shout", body("V_VP9"))).statusCode).toBe(404);
    const done = await call(org, "PUT", "/v1/admin/organisation/mascot/speech/nod", body("V_VP9"));
    expect(done.statusCode, done.body).toBe(200);
    expect((done.json() as OrganisationMascotView).live!.preview.speech).toEqual([
      expect.objectContaining({
        variant: "nod",
        size: 64,
        columns: 2,
        rows: 1,
        frames: [
          [100, 1],
          [101, 2],
        ],
      }),
    ]);
    expect((await call(org, "DELETE", "/v1/admin/organisation/mascot/speech/nod")).json().live.speech).toEqual([]);
  });

  it("takes a folder into a draft and makes it live once; removing the set goes back to the operator's", async () => {
    const org = await signup(ctx.app);
    await plan(org, "business");
    await withOwnSet(org);
    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "own" })).statusCode).toBe(200);
    expect((await call(org, "POST", "/v1/admin/organisation/mascot/draft", {})).json().error).toBe(
      "mascot_rights_unconfirmed",
    );
    expect((await call(org, "POST", "/v1/admin/organisation/mascot/draft", { rights: true })).statusCode).toBe(200);
    for (const slot of ["pose.hello", "role.courses.portrait"]) {
      const r = await raw(
        org,
        `/v1/admin/organisation/mascot/draft/slots/${slot}?rights=confirmed`,
        await picture("png", 40, 40, 2),
      );
      expect(r.statusCode, r.body).toBe(200);
    }
    // Nothing of the draft shows before it goes live.
    expect(Object.keys((await mascotOf(org))!.stills)).toEqual(["emoji.smile"]);
    const [kept] = await sql()<
      { n: number }[]
    >`select count(distinct version)::int as n from tenant_mascot_files where tenant_id = ${tenantOf(org)}`;
    expect(kept!.n).toBe(2);
    const live = await call(org, "POST", "/v1/admin/organisation/mascot/draft/live", {
      skipped: ["notes.txt"],
      rights: true,
    });
    expect(live.statusCode, live.body).toBe(200);
    expect((live.json() as OrganisationMascotView).live!.slots).toEqual([
      "emoji.smile",
      "pose.hello",
      "role.courses.portrait",
    ]);
    forgetMascot(sql());
    expect(Object.keys((await mascotOf(org))!.stills).sort()).toEqual([
      "emoji.smile",
      "pose.hello",
      "role.courses.portrait",
    ]);
    const [entry] = await sql()<{ details: Record<string, unknown> }[]>`
      select details from audit_log where tenant_id = ${tenantOf(org)} and action = 'organisation.mascot_folder_uploaded'`;
    expect(entry!.details).toMatchObject({
      slots: ["pose.hello", "role.courses.portrait"],
      skipped: ["notes.txt"],
      rightsConfirmed: true,
    });

    expect((await call(org, "DELETE", "/v1/admin/organisation/mascot")).statusCode).toBe(200);
    const [t] = await sql()<{ mascot: string }[]>`select mascot from tenants where id = ${tenantOf(org)}`;
    expect(t!.mascot).toBe("operator");
    expect((await sql()`select 1 from tenant_mascot_files where tenant_id = ${tenantOf(org)}`).length).toBe(0);
    forgetMascot(sql());
    expect((await mascotOf(org))?.name).toBe("Opy");
  });
});
