import { inflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import type { AuthResponse } from "@academy/contracts";
import { bearer, createTestApp, operatorSession, signup, uniqueSlug, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { forgetMascot } from "../src/mascot/mascot.js";
import { loadConfig } from "../src/config.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { mailKinds, renderMail } from "../src/mail/templates.js";
import { MASCOT_MAIL_KINDS, mailPortrait, PORTRAIT_MARK, withPortrait } from "../src/mail/mascot.js";
import { sendMonthlyReports } from "../src/pro/report.js";
import { teamsIcons, teamsIconSource, whiteOnTransparent } from "../src/msteams/icons.js";
import { teamsPackage } from "../src/msteams/package.js";
import { botHelp, botName, botWord, markdown } from "../src/bot/ask.js";

/**
 * The mascot outside the web app (ADR 0373): its portrait inside a few mails (never a link, never in
 * security or legal mails), the Teams app's icons from the operator's symbols, and the knowledge bot
 * introducing itself by name. Names here are placeholders: the repository never holds a real figure.
 */

let ctx: TestContext;
const sql = () => ctx.services.sql;
type Org = AuthResponse & { slug: string };

const picture = (format: "webp" | "png", edge: number, colour: { r: number; g: number; b: number }, alpha = 1) => {
  const p = sharp({ create: { width: edge, height: edge, channels: 4, background: { ...colour, alpha } } });
  return (format === "webp" ? p.webp({ lossless: true }) : p.png()).toBuffer();
};
/** A figure on transparent: a filled circle in the middle. */
const circle = async (format: "webp" | "png", edge: number, colour: string) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${edge}" height="${edge}"><circle cx="${edge / 2}" cy="${edge / 2}" r="${edge / 3}" fill="${colour}"/></svg>`,
    ),
  )
    [format === "webp" ? "webp" : "png"](format === "webp" ? { lossless: true } : {})
    .toBuffer();

let portrait192: Buffer;

/** The operator's set: a portrait with its mail copies, and the two symbols. */
async function operatorSet(version = "op1") {
  await sql()`delete from platform_mascot_files`;
  await sql()`delete from platform_mascot`;
  const manifest = {
    stillScale: 0.9,
    stills: {
      portrait: {
        alt: { en: "Opy, the AI learning assistant", de: "Opy, der KI-Lernassistent" },
        files: { "64": "portrait.64.webp", "256": "portrait.256.webp" },
        png: { "96": "portrait.96.png", "192": "portrait.192.png" },
      },
      "symbol.colour": {
        alt: { en: "Opy" },
        files: { "64": "symbol.colour.64.webp", "256": "symbol.colour.256.webp" },
      },
      "symbol.white": { alt: { en: "Opy" }, files: { "64": "symbol.white.64.webp", "256": "symbol.white.256.webp" } },
    },
    speech: [],
  };
  await sql()`insert into platform_mascot (name, spoken_name, manifest, version) values ('Opy', 'Opee', ${sql().json(manifest)}, ${version})`;
  const files: [string, string, Buffer][] = [
    ["portrait.64.webp", "image/webp", await picture("webp", 64, { r: 200, g: 120, b: 40 })],
    ["portrait.256.webp", "image/webp", await picture("webp", 256, { r: 200, g: 120, b: 40 })],
    ["portrait.96.png", "image/png", await picture("png", 96, { r: 200, g: 120, b: 40 })],
    ["portrait.192.png", "image/png", portrait192],
    ["symbol.colour.64.webp", "image/webp", await circle("webp", 64, "#e07020")],
    ["symbol.colour.256.webp", "image/webp", await circle("webp", 256, "#e07020")],
    ["symbol.white.64.webp", "image/webp", await circle("webp", 64, "#f0f0f0")],
    ["symbol.white.256.webp", "image/webp", await circle("webp", 256, "#f0f0f0")],
  ];
  for (const [name, type, bytes] of files) {
    await sql()`insert into platform_mascot_files (version, name, content_type, bytes, sha256, byte_size) values (${version}, ${name}, ${type}, ${bytes}, ${"0".repeat(64)}, ${bytes.length})`;
  }
  forgetMascot(sql());
}

const call = (who: { token: string }, method: "GET" | "PUT" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

/** An organisation with its own set live (a portrait and both symbols), shown to its people. */
async function ownSet(org: Org, name: string) {
  await sql()`insert into organisation_plans (tenant_id, plan) values (${org.user.tenantId!}, 'business') on conflict (tenant_id) do update set plan = excluded.plan`;
  expect((await call(org, "PUT", "/v1/admin/organisation/mascot", { name, spokenName: name })).statusCode).toBe(200);
  for (const slot of ["portrait", "symbol.colour", "symbol.white"]) {
    const up = await ctx.app.inject({
      method: "PUT",
      url: `/v1/admin/organisation/mascot/slots/${slot}?rights=confirmed`,
      payload: await picture("png", 300, { r: 20, g: 160, b: 90 }),
      headers: { ...bearer(org.token), "content-type": "application/octet-stream" },
    });
    expect(up.statusCode, up.body).toBe(200);
  }
  expect((await call(org, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "own" })).statusCode).toBe(200);
}

const claims = (o: AuthResponse) => ({ sub: o.user.id, tid: o.user.tenantId! });

beforeAll(async () => {
  ctx = await createTestApp();
  portrait192 = await picture("png", 192, { r: 200, g: 120, b: 40 });
  await operatorSet();
}, 120_000);
afterAll(async () => {
  await sql()`delete from platform_mascot_files`;
  await sql()`delete from platform_mascot`;
  forgetMascot(sql());
  await ctx.close();
});

describe("the portrait in mails (ADR 0373)", () => {
  const fake = { bytes: Buffer.from("png"), alt: "Opy" };

  it("has a place only in the mails of the list; security, legal and payment mails never get it", () => {
    expect([...MASCOT_MAIL_KINDS]).toEqual(["companion_news", "pro_monthly", "training_certificate"]);
    const kinds = mailKinds();
    expect(kinds.length).toBeGreaterThan(50);
    for (const kind of kinds) {
      const mail = renderMail(kind, "en", "a@b.test", {
        name: "Ann",
        organisation: "Org",
        link: "https://academy.test/x",
      });
      const out = withPortrait(kind, mail, fake);
      const inline = (out.attachments ?? []).filter((a) => a.cid);
      if (MASCOT_MAIL_KINDS.includes(kind)) {
        expect(inline, kind).toHaveLength(1);
        expect(out.html).toContain('src="cid:mascot-portrait@academy"');
      } else {
        expect(mail.html, kind).not.toContain(PORTRAIT_MARK);
        expect(out, kind).toBe(mail);
      }
      // Never a picture address in a mail.
      expect(out.html, kind).not.toContain("/v1/mascot");
    }
    // Named here so a change to the list has to face them.
    const never = [
      "magic",
      "reset",
      "invite",
      "welcome",
      "platform_invite",
      "email_changed",
      "email_change_confirm",
      "email_change_taken",
      "email_change_notice",
      "passkey_added",
      "device_paired",
      "support_action",
      "account_deleted",
      "account_inactive",
      "account_inactive_erased",
      "organisation_erasure_notice",
      "organisation_erased",
      "export_ready",
      "premium_cancelled",
      "premium_withdrawn",
      "premium_review",
      "declaration_received",
      "premium_started",
      "premium_trial_ending",
      "premium_year_ending",
      "purchase_confirmed",
      "contract_new_version",
      "contract_to_accept",
      "marketplace_terms_changed",
      "marketplace_terms_withdrawn",
      "restriction_notice",
      "restriction_lifted",
      "rights_exception",
      "rights_lift_announced",
      "notice_received",
      "notice_decided",
      "statement_of_reasons",
      "notice_to_organisation",
    ];
    for (const kind of never) {
      expect(kinds, kind).toContain(kind);
      expect(MASCOT_MAIL_KINDS, kind).not.toContain(kind);
    }
  });

  it("can't be brought into a mail by a value, and leaves no trace without a portrait", () => {
    const mail = renderMail("message", "en", "a@b.test", {
      name: PORTRAIT_MARK,
      organisation: "Org",
      link: "https://academy.test/x",
      topic: PORTRAIT_MARK,
    });
    expect(mail.html).not.toContain(PORTRAIT_MARK);
    expect(withPortrait("message", mail, fake)).toBe(mail);
    const news = renderMail("companion_news", "en", "a@b.test", {
      name: "Ann",
      organisation: "Org",
      link: "https://academy.test/x",
    });
    const none = withPortrait("companion_news", news, null);
    expect(none.html).not.toContain(PORTRAIT_MARK);
    expect(none.attachments).toBeUndefined();
    // The alt text is escaped.
    expect(withPortrait("companion_news", news, { bytes: fake.bytes, alt: '"><script>$&' }).html).toContain(
      'alt="&quot;&gt;&lt;script&gt;$&amp;"',
    );
  });

  it("is the recipient's set, inline with its alt text in their language; none for the neutral figure or the operator's in another brand", async () => {
    const platform = await mailPortrait(
      sql(),
      { sub: "00000000-0000-0000-0000-000000000000", tid: "", kind: "account" },
      "de",
    );
    expect(platform?.alt).toBe("Opy, der KI-Lernassistent");
    expect(platform?.bytes.equals(portrait192)).toBe(true);
    const out = withPortrait(
      "pro_monthly",
      renderMail("pro_monthly", "de", "a@b.test", {
        name: "Ann",
        organisation: "Academy",
        link: "https://academy.test/insights",
      }),
      platform,
    );
    expect(out.html).toContain('alt="Opy, der KI-Lernassistent"');
    expect(out.attachments).toEqual([
      expect.objectContaining({
        filename: "portrait.png",
        contentType: "image/png",
        cid: "mascot-portrait@academy",
        contentDisposition: "inline",
      }),
    ]);

    const org = await signup(ctx.app);
    expect((await mailPortrait(sql(), claims(org), "en"))?.bytes.equals(portrait192)).toBe(true);
    // In the organisation's own design, not the operator's figure.
    await withTenant(
      sql(),
      { tenantId: org.user.tenantId! },
      (tx) =>
        tx`insert into portal_branding (tenant_id, enabled, title) values (${org.user.tenantId!}, true, 'Org') on conflict (tenant_id) do update set enabled = true`,
    );
    expect(await mailPortrait(sql(), claims(org), "en", org.user.tenantId!)).toBeNull();
    // Its own figure there.
    await ownSet(org, "Owny");
    const own = await mailPortrait(sql(), claims(org), "en", org.user.tenantId!);
    expect(own?.alt).toContain("Owny");
    expect(own && !own.bytes.equals(portrait192)).toBe(true);
    // The neutral figure: no picture.
    expect((await call(org, "PATCH", "/v1/admin/organisation", { mascot: "neutral" })).statusCode).toBe(200);
    expect(await mailPortrait(sql(), claims(org), "en")).toBeNull();
  });

  it("goes out with the monthly Pro report", async () => {
    const email = uniqueSlug("pro") + "@pro.test";
    const s = await operatorSession(ctx, email);
    const [row] = await sql()<{ id: string }[]>`select id from accounts where email = ${email}`;
    const id = row!.id;
    await sql()`insert into platform_plans (account_id) values (${id})`;
    expect((await call(s, "PUT", "/v1/pro/insights/settings", { monthlyEmail: true })).statusCode).toBe(200);
    const mails = ctx.services.mailer as MemoryMailer;
    expect(
      await sendMonthlyReports({ sql: sql(), mailer: mails, config: loadConfig() }, { error: () => {} }, [id]),
    ).toBe(1);
    const sent = mails.last(email)!;
    expect(sent.html).toContain('src="cid:mascot-portrait@academy"');
    expect(sent.attachments?.[0]?.content).toEqual(portrait192);
  });
});

/** The pixels of a PNG made by msteams/package.ts (one IDAT, RGBA, no filter). */
const pixels = (png: Buffer, edge: number) => {
  const idat = png.indexOf("IDAT");
  const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
  const out: [number, number, number, number][] = [];
  for (let y = 0; y < edge; y++)
    for (let x = 0; x < edge; x++) {
      const at = y * (edge * 4 + 1) + 1 + x * 4;
      out.push([raw[at]!, raw[at + 1]!, raw[at + 2]!, raw[at + 3]!]);
    }
  return out;
};

describe("the Teams app's icons (ADR 0373)", () => {
  it("come from the operator's symbols at Teams' sizes, the outline white on transparent", async () => {
    const org = await signup(ctx.app);
    const { icons, source } = await teamsIcons(sql(), org.user.tenantId!);
    expect(source).toBe("mascot:op1");
    expect(await teamsIconSource(sql(), org.user.tenantId!)).toBe("mascot:op1");
    for (const [png, edge] of [
      [icons!.color, 192],
      [icons!.outline, 32],
    ] as const) {
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([edge, edge]);
    }
    const colour = pixels(icons!.color, 192);
    expect(colour.some(([r, g, b, a]) => a === 255 && r > 200 && g < 150 && b < 80)).toBe(true);
    const outline = pixels(icons!.outline, 32);
    for (const [r, g, b, a] of outline) if (a) expect([r, g, b]).toEqual([255, 255, 255]);
    expect(outline.some(([, , , a]) => a === 0)).toBe(true);
    expect(outline.some(([, , , a]) => a === 255)).toBe(true);
    expect(whiteOnTransparent(Buffer.from([10, 20, 30, 8, 10, 20, 30, 200]))).toEqual(
      Buffer.from([0, 0, 0, 0, 255, 255, 255, 200]),
    );

    // They go into the package in place of the generated ones.
    const zip = teamsPackage({
      appId: "6f2c5a1e-1b1d-4c4e-9a7a-0d2b9f1c3e55",
      version: 1,
      clientId: "c-1",
      organisation: "Org",
      product: "Test Academy",
      apiUrl: "https://api.academy.test",
      webUrl: "https://academy.test",
      icons,
    });
    expect(zip.includes(icons!.color)).toBe(true);
    expect(zip.includes(icons!.outline)).toBe(true);
  });

  it("are never an organisation's own; the neutral figure and no set keep the generated ones", async () => {
    const org = await signup(ctx.app);
    await ownSet(org, "Firmy");
    expect((await teamsIcons(sql(), org.user.tenantId!)).source).toBe("mascot:op1");
    expect((await call(org, "PATCH", "/v1/admin/organisation", { mascot: "neutral" })).statusCode).toBe(200);
    expect(await teamsIcons(sql(), org.user.tenantId!)).toEqual({ icons: null, source: "generated" });

    const other = await signup(ctx.app);
    await sql()`delete from platform_mascot_files`;
    await sql()`delete from platform_mascot`;
    forgetMascot(sql());
    try {
      expect(await teamsIcons(sql(), other.user.tenantId!)).toEqual({ icons: null, source: "generated" });
    } finally {
      await operatorSet();
    }
  });
});

describe("the knowledge bot's help (ADR 0373)", () => {
  it("introduces itself by the mascot's name in six languages, and says it is an AI either way", () => {
    expect(botHelp("de", null)).toBe(botWord("de", "help"));
    const named = {
      en: "I’m Opy, an AI assistant.",
      de: "Ich bin Opy, ein KI-Assistent.",
      fr: "Je suis Opy, un assistant d’IA.",
      es: "Soy Opy, un asistente de IA.",
      it: "Sono Opy, un assistente di IA.",
      et: "Olen Opy, tehisintellektil põhinev assistent.",
    } as const;
    for (const [locale, start] of Object.entries(named)) {
      const help = botHelp(locale as keyof typeof named, "Opy");
      expect(help.startsWith(start), locale).toBe(true);
      // The rest is the help as it was.
      expect(help.slice(start.length)).toBe(
        botWord(locale as keyof typeof named, "help").slice(
          botWord(locale as keyof typeof named, "help").indexOf(".") + 1,
        ),
      );
    }
    // AI answers keep their label.
    expect(markdown({ text: "Antwort", sources: [], ai: true }, "de")).toBe("Antwort\n\n_KI-Antwort_");
  });

  it("takes the name from the set the person sees, as plain text; none for the neutral figure", async () => {
    const org = await signup(ctx.app);
    expect(await botName(sql(), { tenantId: org.user.tenantId!, userId: org.user.id })).toBe("Opy");
    expect(await botName(sql(), { tenantId: org.user.tenantId! })).toBe("Opy");
    await ownSet(org, "Lumo");
    expect(await botName(sql(), { tenantId: org.user.tenantId!, userId: org.user.id })).toBe("Lumo");
    expect(await botName(sql(), { tenantId: org.user.tenantId! })).toBe("Lumo");
    await withTenant(
      sql(),
      { tenantId: org.user.tenantId! },
      (tx) =>
        tx`update tenant_mascot set name = ${"*Lu_mo* [x](https://evil.test)"} where tenant_id = ${org.user.tenantId!}`,
    );
    forgetMascot(sql(), org.user.tenantId!);
    expect(await botName(sql(), { tenantId: org.user.tenantId! })).toBe("Lumo xhttpseviltest");
    expect((await call(org, "PATCH", "/v1/admin/organisation", { mascot: "neutral" })).statusCode).toBe(200);
    expect(await botName(sql(), { tenantId: org.user.tenantId!, userId: org.user.id })).toBeNull();
  });
});
