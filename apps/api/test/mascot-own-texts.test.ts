import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import {
  preparedLocales,
  type AuthResponse,
  type MascotResponse,
  type OrganisationMascotView,
} from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { forgetMascot, personaAbout } from "../src/mascot/mascot.js";
import { Persona } from "../src/mascot/own-set.js";
import { deeplSource, deeplTarget, fingerprint, protectNames, settleOrigin, unprotect } from "../src/mascot/texts.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

/**
 * An organisation's mascot texts per language (ADR 0376): every language the platform has for
 * content, a reference language, its own DeepL account (never the platform's), and where each
 * language's text came from beside it in the manifest, which the reading side ignores.
 */
let ctx: TestContext;
let deepl: Server;
const sql = () => ctx.services.sql;
const ORG_KEY = `org-mascot-deepl-${randomBytes(4).toString("hex")}:fx`;
const seen: {
  key: string;
  text: string[];
  source_lang?: string;
  target_lang: string;
  tag_handling?: string;
  ignore_tags?: string[];
}[] = [];
type Org = AuthResponse & { slug: string };

beforeAll(async () => {
  // DeepL: each text back with its target before it; Finnish fails; only the organisation's key gets an answer.
  deepl = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (req.headers.authorization !== `DeepL-Auth-Key ${ORG_KEY}`) return json(403, { message: "wrong key" });
      if (req.url === "/v2/usage") return json(200, { character_count: 0, character_limit: 500000 });
      if (req.url !== "/v2/translate") return json(404, { message: "not found" });
      const q = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Omit<(typeof seen)[number], "key">;
      seen.push({ ...q, key: String(req.headers.authorization) });
      if (q.target_lang === "FI") return json(456, { message: "Quota exceeded" });
      json(200, { translations: q.text.map((t) => ({ text: `${q.target_lang}: ${t}` })) });
    });
  });
  await new Promise<void>((r) => deepl.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({ deeplUrl: `http://127.0.0.1:${(deepl.address() as AddressInfo).port}` });
}, 120_000);
afterAll(async () => {
  await ctx.close();
  await new Promise((r) => deepl.close(r));
});

const call = (who: { token: string }, method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });
const orgView = async (who: { token: string }) => {
  const res = await call(who, "GET", "/v1/admin/organisation/mascot");
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as OrganisationMascotView;
};
const picture = () =>
  sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 30, g: 90, b: 200, alpha: 1 } } })
    .png()
    .toBuffer();
const stored = async (org: AuthResponse) =>
  (
    await sql()<
      {
        manifest: { persona?: unknown; stills: Record<string, { alt: Record<string, string>; altOrigin?: unknown }> };
      }[]
    >`
    select manifest from tenant_mascot where tenant_id = ${org.user.tenantId!}`
  )[0]!.manifest;

/** An organisation on a plan with its own mascot, with a set live: names and one picture. */
async function orgWithSet(): Promise<Org> {
  const org = await signup(ctx.app);
  await sql()`insert into organisation_plans (tenant_id, plan) values (${org.user.tenantId!}, 'business') on conflict (tenant_id) do update set plan = excluded.plan`;
  expect(
    (await call(org, "PUT", "/v1/admin/organisation/mascot", { name: "Owny", spokenName: "Ownee" })).statusCode,
  ).toBe(200);
  const up = await ctx.app.inject({
    method: "PUT",
    url: "/v1/admin/organisation/mascot/slots/emoji.smile?rights=confirmed",
    payload: await picture(),
    headers: { ...bearer(org.token), "content-type": "application/octet-stream" },
  });
  expect(up.statusCode, up.body).toBe(200);
  return org;
}

describe("the texts' building blocks", () => {
  it("fingerprints as the web copy does, and maps the platform's codes to DeepL's", () => {
    expect(fingerprint("")).toBe("811c9dc5");
    expect(fingerprint("a")).toBe("e40c292c");
    expect(fingerprint("  Hello\r\nworld ")).toBe(fingerprint("Hello\nworld"));
    expect([deeplTarget("en"), deeplTarget("pt"), deeplTarget("el"), deeplTarget("ga")]).toEqual([
      "EN-GB",
      "PT-PT",
      "EL",
      null,
    ]);
    expect([deeplSource("en"), deeplSource("pt"), deeplSource("ga")]).toEqual(["EN", "PT", null]);
    expect(preparedLocales.every((l) => deeplTarget(l))).toBe(true);
  });

  it("keeps a text made from the reference as sent made from it as stored, and keeps names away from DeepL", () => {
    const made = fingerprint("{name} smiles.");
    expect(
      settleOrigin(
        {
          reference: "en",
          languages: { de: { by: "deepl", from: made }, fr: { by: "hand" }, et: { by: "deepl", from: made } },
        },
        { en: "{name} smiles." },
        { en: "Owny smiles.", de: "Owny lächelt.", fr: "Owny sourit." },
      ),
    ).toEqual({
      reference: "en",
      languages: { de: { by: "deepl", from: fingerprint("Owny smiles.") }, fr: { by: "hand" } },
    });
    expect(protectNames("{name} & Owny <3", ["Owny"])).toBe("<x>{name}</x> &amp; <x>Owny</x> &lt;3");
    expect(unprotect("<x>{name}</x> &amp; <x>Owny</x> &lt;3")).toBe("{name} & Owny <3");
  });

  it("reads the About text with or without an origin; the reading side gets the text only", () => {
    expect(Persona.safeParse({ about: { en: "A fox." } }).success).toBe(true);
    expect(
      Persona.safeParse({
        about: { en: "A fox.", de: "Ein Fuchs." },
        origin: { reference: "en", languages: { de: { by: "deepl", from: "0a0b0c0d" } } },
      }).success,
    ).toBe(true);
    expect(
      Persona.safeParse({ about: { en: "A fox." }, origin: { reference: "en", languages: { de: { by: "robot" } } } })
        .success,
    ).toBe(false);
    const manifest = {
      stillScale: 0.9,
      stills: {},
      speech: [],
      persona: {
        about: { en: "A fox.", de: "Ein Fuchs." },
        origin: { reference: "en", languages: { de: { by: "deepl" } } },
      },
    };
    expect(personaAbout(manifest as never, "de")).toBe("Ein Fuchs.");
  });
});

describe("an organisation's mascot texts (ADR 0376)", () => {
  it("lists every language for content and says whether the organisation connected DeepL", async () => {
    const org = await orgWithSet();
    const view = await orgView(org);
    expect(view.registry.languages).toEqual([...preparedLocales]);
    expect(view.registry.languages.length).toBeGreaterThanOrEqual(22);
    expect(view.deepl).toBe(false);
    expect(view.limits).toMatchObject({ about: 2000, alt: 200 });
    // An old set: no origin kept, read as before.
    expect(view.live).toMatchObject({ aboutOrigin: null, altOrigin: {} });
    expect((await call(org, "PUT", "/v1/admin/integrations/deepl", { apiKey: ORG_KEY })).statusCode).toBe(200);
    expect((await orgView(org)).deepl).toBe(true);
  });

  it("translates with the organisation's own DeepL only: codes mapped, the name kept, failures and missing languages per language, nothing stored", async () => {
    const org = await orgWithSet();
    const ask = { kind: "about", from: "de", text: "Owny ist ein Fuchs.", to: ["en", "pt", "fi", "ga", "de"] };
    // Not connected: refused, whatever the platform has; the platform's key is never used for it.
    expect((await call(org, "POST", "/v1/admin/organisation/mascot/translate", ask)).json().error).toBe(
      "mascot_deepl_not_connected",
    );
    expect((await call(org, "PUT", "/v1/admin/integrations/deepl", { apiKey: ORG_KEY })).statusCode).toBe(200);
    seen.length = 0;
    const res = await call(org, "POST", "/v1/admin/organisation/mascot/translate", ask);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      texts: { en: "EN-GB: Owny ist ein Fuchs.", pt: "PT-PT: Owny ist ein Fuchs." },
      skipped: [{ language: "ga", reason: "unsupported" }],
      failed: [{ language: "fi", message: expect.any(String) }],
    });
    expect(seen.map((q) => [q.source_lang, q.target_lang])).toEqual([
      ["DE", "EN-GB"],
      ["DE", "PT-PT"],
      ["DE", "FI"],
    ]);
    expect(seen[0]!.text).toEqual(["<x>Owny</x> ist ein Fuchs."]);
    expect(seen[0]).toMatchObject({ tag_handling: "xml", ignore_tags: ["x"] });
    expect(new Set(seen.map((q) => q.key))).toEqual(new Set([`DeepL-Auth-Key ${ORG_KEY}`]));
    expect((await stored(org)).persona).toBeUndefined();
    const [logged] = await sql()<{ details: Record<string, unknown> }[]>`
      select details from audit_log where tenant_id = ${org.user.tenantId!} and action = 'organisation.mascot_texts_translated'`;
    expect(logged?.details).toEqual({
      kind: "about",
      from: "de",
      languages: ["en", "pt"],
      skipped: ["ga"],
      failed: ["fi"],
      chars: 38,
    });

    for (const bad of [
      { ...ask, text: "  " },
      { ...ask, kind: "alt", text: "x".repeat(401) },
      { ...ask, kind: "alt", text: "a <b>" },
      { ...ask, to: [] },
      { ...ask, from: "ga" },
    ]) {
      expect(
        (await call(org, "POST", "/v1/admin/organisation/mascot/translate", bad)).json().error,
        JSON.stringify(bad).slice(0, 60),
      ).toBe("mascot_translate_invalid");
    }
  });

  it("is for the organisation's global administrators, with the plan's feature", async () => {
    const org = await orgWithSet();
    expect((await call(org, "PUT", "/v1/admin/integrations/deepl", { apiKey: ORG_KEY })).statusCode).toBe(200);
    const ask = { kind: "alt", from: "en", text: "Owny smiles.", to: ["de"] };
    const admin = await addUser(ctx.app, org, "org_admin");
    const learner = await addUser(ctx.app, org, "student");
    expect((await call(admin, "POST", "/v1/admin/organisation/mascot/translate", ask)).statusCode).toBe(403);
    expect((await call(learner, "POST", "/v1/admin/organisation/mascot/translate", ask)).statusCode).toBe(403);
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/admin/organisation/mascot/translate", payload: ask }))
        .statusCode,
    ).toBe(401);
    await sql()`update organisation_plans set plan = 'pro' where tenant_id = ${org.user.tenantId!}`;
    expect((await call(org, "POST", "/v1/admin/organisation/mascot/translate", ask)).json().error).toBe(
      "plan_feature_missing",
    );
  });

  it("saves the texts with where each came from; people still get the text in their language", async () => {
    const org = await orgWithSet();
    const learner = await addUser(ctx.app, org, "student");
    expect((await call(org, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "own" })).statusCode).toBe(200);

    const madeAbout = fingerprint("Ein Fuchs.");
    const about = await call(org, "PUT", "/v1/admin/organisation/mascot/persona", {
      about: { de: "Ein Fuchs.", en: "A fox.", fr: "Un renard.", et: "" },
      origin: {
        reference: "de",
        languages: { en: { by: "deepl", from: madeAbout }, fr: { by: "hand" }, et: { by: "deepl", from: madeAbout } },
      },
    });
    expect(about.statusCode, about.body).toBe(200);
    expect((about.json() as OrganisationMascotView).live?.aboutOrigin).toEqual({
      reference: "de",
      languages: { en: { by: "deepl", from: madeAbout }, fr: { by: "hand" } },
    });

    const made = fingerprint("{name} smiles.");
    const alt = await call(org, "PUT", "/v1/admin/organisation/mascot/slots/emoji.smile/alt", {
      alt: { en: "{name} smiles.", de: "{name} lächelt." },
      origin: { reference: "en", languages: { de: { by: "deepl", from: made } } },
    });
    expect(alt.statusCode, alt.body).toBe(200);
    const still = (await stored(org)).stills["emoji.smile"]!;
    expect(still.alt).toEqual({ en: "Owny smiles.", de: "Owny lächelt." });
    expect(still.altOrigin).toEqual({
      reference: "en",
      languages: { de: { by: "deepl", from: fingerprint("Owny smiles.") } },
    });
    // A new picture keeps the texts and their origin.
    const up = await ctx.app.inject({
      method: "PUT",
      url: "/v1/admin/organisation/mascot/slots/emoji.smile?rights=confirmed",
      payload: await picture(),
      headers: { ...bearer(org.token), "content-type": "application/octet-stream" },
    });
    expect((up.json() as OrganisationMascotView).live?.altOrigin["emoji.smile"]).toEqual(still.altOrigin);

    // The reading side is unchanged: the text in the person's language, never the origin.
    forgetMascot(sql(), org.user.tenantId!);
    const mine = await call(learner, "GET", "/v1/mascot?lang=de");
    expect(mine.statusCode, mine.body).toBe(200);
    const m = (mine.json() as MascotResponse).mascot!;
    expect(m.stills["emoji.smile"]?.alt).toBe("Owny lächelt.");
    expect(JSON.stringify(m)).not.toContain("altOrigin");
    expect(JSON.stringify(m)).not.toContain("origin");

    // Saved without an origin, the texts are kept without one.
    await call(org, "PUT", "/v1/admin/organisation/mascot/persona", { about: { en: "A fox." } });
    expect((await orgView(org)).live?.aboutOrigin).toBeNull();
    expect(
      (
        await call(org, "PUT", "/v1/admin/organisation/mascot/persona", {
          about: { en: "x" },
          origin: { reference: "en", languages: { de: { by: "robot" } } },
        })
      ).json().error,
    ).toBe("mascot_persona_invalid");
  });
});
