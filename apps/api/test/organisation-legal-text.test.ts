import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  InvitationInfo,
  OrganisationLegalDocumentView,
  OrganisationProfileView,
  PublicCatalog,
  PrivacyNoticeView,
} from "@academy/contracts";
import { MAX_ORGANISATION_LEGAL_MARKDOWN } from "@academy/contracts";
import { addUser, bearer, createTestApp, platformAccountSession, signup, type TestContext } from "./helpers.js";
import { renderLegalMarkdown } from "../src/modules/organisation/legal-text.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { confirmationDetails } from "../src/modules/commerce/confirmation.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const save = (u: AuthResponse, legal: object) => call(u, "PATCH", "/v1/admin/organisation", { legal });
const profile = async (u: AuthResponse) =>
  (await call(u, "GET", "/v1/admin/organisation")).json<OrganisationProfileView>().organisation;

describe("an organisation's own legal text, rendered and sanitised by the API (ADR 0350)", () => {
  it("renders Markdown into the plain structure of the operator's own texts", () => {
    expect(
      renderLegalMarkdown(
        "# Impressum\n\n##### Klein\n\nText mit **fett** und [Seite](https://example.com) und [Mail](mailto:info@example.com).\n\n| A | B |\n|---|---|\n| 1 | 2 |",
      ),
    ).toBe(
      '<h2>Impressum</h2>\n<h4>Klein</h4>\n<p>Text mit <strong>fett</strong> und <a href="https://example.com" target="_blank" rel="noopener noreferrer">Seite</a> und <a href="mailto:info@example.com">Mail</a>.</p>\n<table>\n<thead>\n<tr>\n<th>A</th>\n<th>B</th>\n</tr>\n</thead>\n<tbody><tr>\n<td>1</td>\n<td>2</td>\n</tr>\n</tbody></table>',
    );
  });

  it("lets no script, raw HTML, image, id, style or unsafe link through", () => {
    const html = renderLegalMarkdown(
      [
        "<script>alert(1)</script>",
        '<img src="x" onerror="alert(1)">',
        '<div id="x" style="color:red" onclick="alert(1)">Block</div>',
        "![Bild](https://tracker.example/pixel.png)",
        "[js](javascript:alert(1)) [data](data:text/html,<b>x</b>) [rel](//evil.example/x) [vb](vbscript:msgbox)",
        '<a href="https://example.com" onclick="alert(1)" target="_self">roh</a>',
        '<iframe src="https://evil.example"></iframe><style>body{}</style>',
      ].join("\n\n"),
    );
    for (const bad of [
      "<script",
      "alert(1)</",
      "<img",
      "onerror",
      "onclick",
      "<div",
      "id=",
      "style",
      "<iframe",
      "javascript:",
      "data:",
      "vbscript:",
      "//evil",
      "pixel.png",
      "_self",
    ]) {
      expect(html, bad).not.toContain(bad);
    }
    // What is left of it: text, and the safe link with the attributes the API sets itself.
    expect(html).toContain("Block");
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">roh</a>');
  });
});

describe("own texts under Legal texts (ADR 0350)", () => {
  it("saves Markdown with the API's HTML in the stored shape the website reads, and keeps the date while the text stays", async () => {
    const owner = await signup(ctx.app);
    const res = await save(owner, {
      imprint: { text: "# Impressum\n\nMusterfirma OÜ, UTC" },
      privacy: "https://example.com/privacy",
    });
    expect(res.statusCode).toBe(200);
    const first = res.json<OrganisationProfileView>().organisation.legal.imprint;
    expect(first).toEqual({
      text: {
        markdown: "# Impressum\n\nMusterfirma OÜ, UTC",
        html: "<h2>Impressum</h2>\n<p>Musterfirma OÜ, UTC</p>",
        updatedAt: expect.any(String),
      },
    });

    const [row] = await ctx.services.sql<
      { legal: Record<string, unknown> }[]
    >`select legal from organisation_profiles where tenant_id = ${owner.user.tenantId}`;
    expect(row!.legal).toEqual({ imprint: first, privacy: { url: "https://example.com/privacy" } });

    // Saving the same text again (the form sends every document) keeps its date.
    await save(owner, { imprint: { text: "# Impressum\n\nMusterfirma OÜ, UTC" } });
    expect((await profile(owner)).legal.imprint).toEqual(first);
    const changed = (
      await save(owner, { imprint: { text: "# Impressum\n\nMusterfirma OÜ, Tartu" } })
    ).json<OrganisationProfileView>().organisation.legal.imprint;
    expect(changed && "text" in changed && changed.text.html).toBe("<h2>Impressum</h2>\n<p>Musterfirma OÜ, Tartu</p>");

    // Switching to a link replaces it; an empty text removes the document.
    await save(owner, { privacy: { text: "Wir verarbeiten …" } });
    expect(Object.keys((await profile(owner)).legal).sort()).toEqual(["imprint", "privacy"]);
    await save(owner, { imprint: { text: "   \n " }, privacy: "https://example.com/datenschutz" });
    expect((await profile(owner)).legal).toEqual({ privacy: { url: "https://example.com/datenschutz" } });
  });

  it("never takes HTML from the client, refuses a text over the limit, and lets only administrators edit", async () => {
    const owner = await signup(ctx.app);
    expect((await save(owner, { imprint: { text: "Hallo", html: "<script>alert(1)</script>" } })).statusCode).toBe(400);
    expect((await save(owner, { imprint: { text: "x".repeat(MAX_ORGANISATION_LEGAL_MARKDOWN + 1) } })).statusCode).toBe(
      400,
    );
    const long = await save(owner, { imprint: { text: "x".repeat(MAX_ORGANISATION_LEGAL_MARKDOWN) } });
    expect(long.statusCode).toBe(200);
    // Markdown that renders to nothing is no document.
    expect(
      (await save(owner, { terms: { text: "<script>alert(1)</script>" } })).json<OrganisationProfileView>().organisation
        .legal.terms,
    ).toBeUndefined();

    const member = await addUser(ctx.app, owner, "student");
    expect((await save(member, { imprint: { text: "Fremd" } })).statusCode).toBe(403);
    expect((await profile(owner)).legal.imprint).toMatchObject({
      text: { markdown: "x".repeat(MAX_ORGANISATION_LEGAL_MARKDOWN) },
    });
  });

  it("links an own text without its text on the public views, and shows it signed in on the portal's page", async () => {
    const owner = await signup(ctx.app);
    await save(owner, { imprint: { text: "Musterfirma OÜ" }, sales: "https://example.com/agb" });
    const imprint = (await profile(owner)).legal.imprint as { text: { html: string; updatedAt: string } };
    const page = (slug: string, doc: string, u?: AuthResponse) =>
      ctx.app.inject({
        method: "GET",
        url: `/v1/orgs/${slug}/legal/${doc}`,
        ...(u ? { headers: bearer(u.token) } : {}),
      });

    // Not published: only people signed in at the organisation see it (its privacy notice for its own staff).
    const outsider = await platformAccountSession(ctx);
    const member = await addUser(ctx.app, owner, "student");
    expect((await page(owner.slug, "imprint")).statusCode).toBe(401);
    expect((await page(owner.slug, "imprint", outsider)).statusCode).toBe(404);
    const own = (await page(owner.slug, "imprint", member)).json<OrganisationLegalDocumentView>();
    expect(own).toEqual({
      organisation: { slug: owner.slug, name: `Org ${owner.slug}`, logoUrl: null },
      doc: "imprint",
      source: { text: { updatedAt: imprint.text.updatedAt } },
      html: "<p>Musterfirma OÜ</p>",
      listed: false,
    });

    // Online only with a privacy notice too (ADR 0485).
    await call(owner, "PATCH", "/v1/admin/organisation", {
      published: true,
      legal: { privacy: "https://example.com/privacy" },
    });
    const catalog = (
      await ctx.app.inject({ method: "GET", url: `/v1/public/orgs/${owner.slug}`, headers: bearer(outsider.token) })
    ).json<PublicCatalog>();
    expect(catalog.organisation.legal).toEqual({
      imprint: { text: { updatedAt: imprint.text.updatedAt } },
      privacy: { url: "https://example.com/privacy" },
      sales: { url: "https://example.com/agb" },
    });
    expect(JSON.stringify(catalog)).not.toContain("Musterfirma");

    const listed = (await page(owner.slug, "imprint", outsider)).json<OrganisationLegalDocumentView>();
    expect(listed).toMatchObject({ html: "<p>Musterfirma OÜ</p>", listed: true });
    expect((await page(owner.slug, "sales", outsider)).json<OrganisationLegalDocumentView>()).toMatchObject({
      source: { url: "https://example.com/agb" },
      html: null,
    });
    expect((await page(owner.slug, "terms", outsider)).statusCode).toBe(404);
    expect((await page(owner.slug, "cookies", outsider)).statusCode).toBe(404);
    expect((await page("no-such-org", "imprint", outsider)).statusCode).toBe(404);
  });

  it("names a privacy notice written here in the members' notices and shows it in the invitation", async () => {
    const owner = await signup(ctx.app);
    await save(owner, { privacy: { text: "## Datenschutz\n\nWir nutzen die Academy für Schulungen." } });
    const member = await addUser(ctx.app, owner, "student");
    const notice = (await call(member, "GET", "/v1/me/privacy-notice")).json<PrivacyNoticeView>();
    expect(notice.organisation).toMatchObject({
      slug: owner.slug,
      privacy: { text: { updatedAt: expect.any(String) } },
      listed: false,
    });
    expect(JSON.stringify(notice)).not.toContain("Schulungen");

    const email = `neu@${owner.slug}.test`;
    const invited = await ctx.app.inject({
      method: "POST",
      url: "/v1/users",
      headers: bearer(owner.token),
      payload: { email, name: "Neu", roles: ["student"] },
    });
    expect(invited.statusCode).toBe(201);
    const mail = (ctx.services.mailer as MemoryMailer).last(email);
    const token = decodeURIComponent(/#token=([^\s"<]+)/.exec(mail!.text)![1]!);
    const info = (
      await ctx.app.inject({ method: "GET", url: `/v1/auth/invite?token=${encodeURIComponent(token)}` })
    ).json<InvitationInfo>();
    expect(info.privacy).toEqual({
      slug: owner.slug,
      source: { text: { updatedAt: expect.any(String) } },
      html: "<h2>Datenschutz</h2>\n<p>Wir nutzen die Academy für Schulungen.</p>",
    });
  });
});

describe("the purchase confirmation's links to the seller's texts (ADR 0350)", () => {
  const purchase = {
    tenantId: "t",
    zone: "Europe/Paris",
    userId: "u",
    title: "Kurs",
    amountCents: 4900,
    currency: "eur",
    onInvoice: false,
    waiverAt: null,
    waiverKind: null,
    waiverTwoStep: false,
    resale: false,
    link: "https://portal.academy.example/courses/1",
  };
  const legal = {
    sales: { text: { updatedAt: "2026-11-12T10:00:00.000Z" } },
    withdrawal: { url: "https://example.com/widerruf" },
    imprint: { termlyId: "0f6a2b5c-1d3e-4f70-8a9b-0c1d2e3f4a5b" },
  };
  const lines = (listed: boolean, site: string | null) =>
    confirmationDetails(
      purchase,
      { slug: "acme", name: "Acme", legal, listed },
      "https://portal.academy.example",
      "en",
      site,
    ).filter((l) => l.includes("http"));

  it("lead to the website profile while the organisation is listed there, else to the portal's page", () => {
    expect(lines(true, "https://academy.example")).toEqual([
      "Terms of sale: https://academy.example/organisations/acme/legal/sales",
      "Withdrawal information: https://example.com/widerruf",
      "Imprint: https://academy.example/organisations/acme/legal/imprint",
    ]);
    expect(lines(false, "https://academy.example")[0]).toBe(
      "Terms of sale: https://portal.academy.example/o/acme/legal/sales",
    );
    expect(lines(true, null)[0]).toBe("Terms of sale: https://portal.academy.example/o/acme/legal/sales");
  });
});
