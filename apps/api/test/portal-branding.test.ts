// An organisation's portal look: settings, who sees and changes it, branded mail, the palette and the portal's
// own logo. One part of the portal branding tests; domains and the hand-off are in portal-branding-domains.test.ts.
import { randomBytes } from "node:crypto";
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import type { AuthResponse, BrandingView } from "@academy/contracts";
import {
  createTestApp,
  signup,
  addUser,
  bearer,
  catalogLearner,
  publishOrganisation,
  type TestContext,
} from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import type { PortalDns } from "../src/modules/organisation/portal-provision.js";
import { renderMail } from "../src/mail/templates.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { brandMail } from "../src/mail/branding.js";
let ctx: TestContext;
const config = { ...loadConfig(), webUrl: "https://academy.example.net", corsOrigins: ["https://academy.example.net"] };
const proofs = new Map<string, string>();
const dns: PortalDns = {
  resolveTxt: async (h) => (proofs.has(h) ? [[proofs.get(h)!]] : []),
  addresses: async () => ["93.184.216.34"],
};
const call = (u: AuthResponse, method: "GET" | "PUT" | "POST" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const path = "/v1/admin/branding";
const settings = {
  enabled: true,
  title: "My Academy",
  primaryColor: "#254166",
  welcome: "Welcome to learning",
  emailFooter: "Learning together",
};
const host = () => "learn-" + randomBytes(6).toString("hex") + ".example.com";
beforeAll(async () => {
  ctx = await createTestApp(config);
  ctx.services.dns.resolveTxt = dns.resolveTxt;
}, 60_000);
afterAll(async () => ctx?.close());
describe("organisation portal branding and domains", () => {
  it("defaults to platform branding, validates contrast and isolates tenant settings", async () => {
    const a = await signup(ctx.app),
      b = await signup(ctx.app);
    expect((await call(a, "GET", path)).json<BrandingView>().branding.enabled).toBe(false);
    expect((await call(a, "PUT", path, settings)).statusCode).toBe(200);
    expect((await call(b, "GET", path)).json<BrandingView>().branding.enabled).toBe(false);
    for (const primaryColor of ["#ffffff", "#ffff00", "red", "url(javascript:alert(1))"]) {
      expect((await call(a, "PUT", path, { ...settings, primaryColor })).statusCode).toBe(400);
    }
    const r = await ctx.app.inject({ url: "/v1/public/orgs/" + a.slug + "/branding" });
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.json().branding).toMatchObject({ ...settings, emailFooter: "" });
    const own = await withTenant(
      ctx.services.sql,
      { tenantId: b.user.tenantId },
      (tx) => tx`select * from portal_branding where tenant_id=${a.user.tenantId}`,
    );
    expect(own).toHaveLength(0);
  });
  it("shows the look to the organisation's people, never to the platform's free learners in it (ADR 0403)", async () => {
    const a = await signup(ctx.app);
    expect((await call(a, "PUT", path, { ...settings, enabled: true })).statusCode).toBe(200);
    const member = await addUser(ctx.app, a, "student");
    expect(
      (await ctx.app.inject({ url: "/v1/me/branding", headers: bearer(member.token) })).json().branding,
    ).toMatchObject({ enabled: true });
    await publishOrganisation(ctx.app, a);
    const free = await catalogLearner(ctx, a.slug);
    expect((await ctx.app.inject({ url: "/v1/me/branding", headers: bearer(free.token) })).json()).toEqual({
      branding: null,
    });
  });
  it("requires current active internal administrator rights for every mutation", async () => {
    const a = await signup(ctx.app),
      student = await addUser(ctx.app, a, "student"),
      stale = await addUser(ctx.app, a, "org_admin");
    expect((await call(student, "PUT", path, settings)).statusCode).toBe(403);
    await ctx.services.sql`update users set roles=array['student'] where id=${stale.user.id}`;
    expect((await call(stale, "PUT", path, settings)).statusCode).toBe(403);
    expect((await call(stale, "PUT", path + "/domain", { hostname: host() })).statusCode).toBe(403);
    expect((await ctx.app.inject({ url: path })).statusCode).toBe(401);
  });
  it("brands trusted organisation mail, escapes text, retains security links and leaves platform mail alone", async () => {
    const a = await signup(ctx.app);
    await call(a, "PUT", path, { ...settings, title: "My <Academy>", emailFooter: "<script>alert(1)</script>" });
    const mail = renderMail("invite", "de", "learner@example.com", {
      tenantId: a.user.tenantId,
      name: "Alice",
      organisation: "Org",
      link: "https://academy.example.net/auth/invite#token=secret",
    });
    const out = await brandMail(ctx.services.sql, config, mail);
    expect(out.html).toContain("My &lt;Academy&gt;");
    expect(out.html).not.toContain("<script>");
    expect(out.html).toContain("#254166");
    expect(out.text).toContain(mail.text);
    expect(out.brandingTenantId).toBeUndefined();
    // Platform mail: not branded, but it names who sends it (ADR 0279).
    const platform = await brandMail(ctx.services.sql, config, { ...mail, brandingTenantId: undefined });
    expect(platform.html).not.toContain("My &lt;Academy&gt;");
    expect(platform.text).toBe(
      mail.text + "\n\nTest Operator Ltd · 1 Test Street, 10115 Berlin, Germany · Registernummer HRB 1",
    );
    expect(platform.html).toContain(
      "Test Operator Ltd · 1 Test Street, 10115 Berlin, Germany · Registernummer HRB 1</p></body>",
    );
    const learner = await addUser(ctx.app, a, "student");
    expect((ctx.services.mailer as MemoryMailer).last(learner.user.email)?.html).toContain("My &lt;Academy&gt;");
    await call(a, "PUT", path, { ...settings, enabled: false });
    expect((await brandMail(ctx.services.sql, config, mail)).html).toBe(mail.html);
  });
  // ADR 0403: the organisation's own palette and portal logo.
  it("saves the palette, keeps colours an older client leaves out and resets them with null", async () => {
    const a = await signup(ctx.app);
    const palette = { accentColor: "#FF8800", navColor: "#0b1f3a", headerColor: "#f5f0e6" };
    expect((await call(a, "PUT", path, { ...settings, ...palette })).json<BrandingView>().branding).toMatchObject({
      accentColor: "#ff8800",
      navColor: "#0b1f3a",
      headerColor: "#f5f0e6",
    });
    // The save of an older client (primary colour only) leaves the other colours as they are.
    expect((await call(a, "PUT", path, { ...settings, title: "Renamed" })).json<BrandingView>().branding).toMatchObject(
      { title: "Renamed", accentColor: "#ff8800", navColor: "#0b1f3a" },
    );
    expect((await call(a, "PUT", path, { ...settings, navColor: null })).json<BrandingView>().branding).toMatchObject({
      navColor: null,
      accentColor: "#ff8800",
      headerColor: "#f5f0e6",
    });
    for (const bad of [
      { navColor: "#6e7a7a" },
      { headerColor: "#6e7a7a" },
      { accentColor: "red" },
      { accentColor: "#123456;}body{display:none" },
      { navColor: "var(--x)" },
    ]) {
      expect((await call(a, "PUT", path, { ...settings, ...bad })).statusCode, JSON.stringify(bad)).toBe(400);
    }
    // Members read the look they work in; the public page shows it without the mail footer.
    const member = await addUser(ctx.app, a, "student");
    expect((await call(member, "GET", "/v1/me/branding")).json().branding).toMatchObject({
      accentColor: "#ff8800",
      headerColor: "#f5f0e6",
      emailFooter: "",
    });
  });
  it("takes a raster portal logo of its own and falls back to the public page's logo", async () => {
    const a = await signup(ctx.app),
      b = await signup(ctx.app),
      student = await addUser(ctx.app, a, "student");
    const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
    const upload = (u: AuthResponse, url: string, body: Buffer, type = "image/png") =>
      ctx.app.inject({ method: "PUT", url, headers: { ...bearer(u.token), "content-type": type }, payload: body });
    expect((await upload(a, path + "/logo", Buffer.from("<svg onload=alert(1)>"), "image/png")).statusCode).toBe(415);
    expect((await upload(a, path + "/logo", Buffer.alloc(2 * 1024 * 1024 + 10, 0xff))).statusCode).toBe(413);
    expect((await upload(student, path + "/logo", PNG)).statusCode).toBe(403);
    expect((await call(student, "DELETE", path + "/logo")).statusCode).toBe(403);
    // No logo yet: none is shown, the portal keeps the platform's.
    expect((await call(a, "GET", path)).json<BrandingView>().branding).toMatchObject({
      logoUrl: null,
      portalLogoUrl: null,
    });
    const page = (await upload(a, "/v1/admin/organisation/logo", PNG)).json<{ organisation: { logoUrl: string } }>()
      .organisation.logoUrl;
    expect((await call(a, "GET", path)).json<BrandingView>().branding).toMatchObject({
      logoUrl: page,
      portalLogoUrl: null,
    });
    const own = (await upload(a, path + "/logo", PNG)).json<BrandingView>().branding;
    expect(own.portalLogoUrl).toMatch(new RegExp(`^/v1/logos/${a.user.tenantId}/[\\w-]+\\.png$`));
    expect(own.logoUrl).toBe(own.portalLogoUrl);
    // Uploading a logo neither switches the look on nor changes its other settings.
    expect(own).toMatchObject({ enabled: false });
    expect((await ctx.app.inject({ url: own.portalLogoUrl! })).statusCode).toBe(200);
    const replaced = (
      await upload(
        a,
        path + "/logo",
        Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 1)]),
        "image/jpeg",
      )
    ).json<BrandingView>().branding;
    expect(replaced.portalLogoUrl).toMatch(/\.jpg$/);
    expect((await ctx.app.inject({ url: own.portalLogoUrl! })).statusCode).toBe(404);
    expect((await call(b, "GET", path)).json<BrandingView>().branding.portalLogoUrl).toBeNull();
    const removed = (await call(a, "DELETE", path + "/logo")).json<BrandingView>().branding;
    expect(removed).toMatchObject({ portalLogoUrl: null, logoUrl: page });
    expect((await ctx.app.inject({ url: replaced.portalLogoUrl! })).statusCode).toBe(404);
    const actions = await withTenant(
      ctx.services.sql,
      { tenantId: a.user.tenantId },
      (tx) =>
        tx<
          { action: string }[]
        >`select action from audit_log where tenant_id=${a.user.tenantId} and action like 'portal.logo_%' order by created_at`,
    );
    expect(actions.map((r) => r.action)).toEqual(["portal.logo_changed", "portal.logo_changed", "portal.logo_removed"]);
  });
  it("puts the portal's own logo into the organisation's mail", async () => {
    const a = await signup(ctx.app);
    const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
    const logo = (
      await ctx.app.inject({
        method: "PUT",
        url: path + "/logo",
        headers: { ...bearer(a.token), "content-type": "image/png" },
        payload: PNG,
      })
    ).json<BrandingView>().branding.portalLogoUrl!;
    expect((await call(a, "PUT", path, settings)).statusCode).toBe(200);
    const mail = renderMail("invite", "de", "learner@example.com", {
      tenantId: a.user.tenantId,
      name: "Alice",
      organisation: "Org",
      link: "https://academy.example.net/auth/invite#token=secret",
    });
    expect((await brandMail(ctx.services.sql, config, mail)).html).toContain(config.cell.apiUrl + logo);
  });
});
