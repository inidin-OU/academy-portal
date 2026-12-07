import { CONSENT_TEXTS } from "@academy/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  OrganisationCard,
  OrganisationProfileView,
  PlatformCourse,
  PublicCatalog,
  PublicCourseDetail,
  PublicPage,
  PublicPlatform,
} from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  platformAccountSession,
  publishOrganisation,
  signup,
  uniqueSlug,
  type TestContext,
  LEGAL_TEXTS,
} from "./helpers.js";

/** What a page needs to go online (ADR 0485). */
const PAGE_TEXTS = { imprint: "https://example.org/imprint", privacy: "https://example.org/privacy" };

let ctx: TestContext;
/** Someone signed in to the platform: organisations' pages, photos and pictures are for signed-in people (ADR 0337). */
let viewer: AuthResponse;
beforeAll(async () => {
  ctx = await createTestApp();
  viewer = await platformAccountSession(ctx);
}, 60_000);
afterAll(() => ctx.close());

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const profile = async (u: AuthResponse) =>
  (await call(u, "GET", "/v1/admin/organisation")).json<OrganisationProfileView>();
const uploadLogo = (u: AuthResponse, body: Buffer, type = "image/png") =>
  ctx.app.inject({
    method: "PUT",
    url: "/v1/admin/organisation/logo",
    headers: { ...bearer(u.token), "content-type": type },
    payload: body,
  });
const get = (url: string) => ctx.app.inject({ method: "GET", url, headers: bearer(viewer.token) });

describe("organisation profile", () => {
  it("starts empty and unpublished, and saves only the fields sent", async () => {
    const owner = await signup(ctx.app);
    const start = await profile(owner);
    expect(start.organisation).toMatchObject({
      slug: owner.slug,
      tagline: "",
      about: "",
      logoUrl: null,
      links: [],
      trainerIds: [],
      published: false,
      publishedAt: null,
    });

    const saved = (
      await call(owner, "PATCH", "/v1/admin/organisation", {
        tagline: " Erste Hilfe für Betriebe ",
        about: "Seit 2010.\n\nIn ganz Hessen.",
        website: "https://erste-hilfe.example.com",
        email: "Kontakt@Erste-Hilfe.example.com",
        phone: "+49 69 123456",
        links: [{ label: "LinkedIn", url: "https://www.linkedin.com/company/example" }],
      })
    ).json<OrganisationProfileView>();
    expect(saved.organisation).toMatchObject({
      tagline: "Erste Hilfe für Betriebe",
      about: "Seit 2010.\n\nIn ganz Hessen.",
      website: "https://erste-hilfe.example.com",
      email: "kontakt@erste-hilfe.example.com",
      phone: "+49 69 123456",
      links: [{ label: "LinkedIn", url: "https://www.linkedin.com/company/example" }],
      published: false,
    });

    const partly = // Online only with its imprint and privacy notice (ADR 0485).
      (
        await call(owner, "PATCH", "/v1/admin/organisation", { website: null, published: true, legal: PAGE_TEXTS })
      ).json<OrganisationProfileView>();
    expect(partly.organisation).toMatchObject({ tagline: "Erste Hilfe für Betriebe", website: null, published: true });
    expect(partly.organisation.publishedAt).not.toBeNull();
    const off = (
      await call(owner, "PATCH", "/v1/admin/organisation", { published: false })
    ).json<OrganisationProfileView>();
    expect(off.organisation.published).toBe(false);

    const log = JSON.stringify((await call(owner, "GET", "/v1/admin/audit")).json());
    expect(log).toContain("organisation.profile_changed");
    expect(log).toContain("organisation.published");
    expect(log).toContain("organisation.unpublished");
  });

  it("refuses links that aren't web addresses and texts that are too long", async () => {
    const owner = await signup(ctx.app);
    const bad = [
      { website: "javascript:alert(1)" },
      { website: "ftp://example.com" },
      { links: [{ label: "x", url: "data:text/html,<script>" }] },
      { links: Array.from({ length: 7 }, (_, i) => ({ label: `L${i}`, url: "https://example.com" })) },
      { email: "not an address" },
      { tagline: "x".repeat(301) },
      { about: "x".repeat(5001) },
      { name: " " },
    ];
    for (const body of bad)
      expect((await call(owner, "PATCH", "/v1/admin/organisation", body)).statusCode, JSON.stringify(body)).toBe(400);
  });

  it("is for administrators only, and each organisation edits only its own", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    for (const u of [trainer, learner]) {
      expect((await call(u, "GET", "/v1/admin/organisation")).statusCode).toBe(403);
      expect((await call(u, "PATCH", "/v1/admin/organisation", { tagline: "Gehackt" })).statusCode).toBe(403);
      expect((await uploadLogo(u, PNG)).statusCode).toBe(403);
      expect((await call(u, "DELETE", "/v1/admin/organisation/logo")).statusCode).toBe(403);
    }
    expect((await ctx.app.inject({ method: "GET", url: "/v1/admin/organisation" })).statusCode).toBe(401);

    const admin = await addUser(ctx.app, owner, "org_admin");
    await call(admin, "PATCH", "/v1/admin/organisation", {
      tagline: "Unsere Akademie",
      published: true,
      legal: PAGE_TEXTS,
    });

    const other = await signup(ctx.app);
    await call(other, "PATCH", "/v1/admin/organisation", { tagline: "Andere Akademie", name: "Andere" });
    expect((await profile(owner)).organisation).toMatchObject({ tagline: "Unsere Akademie", published: true });
    expect((await profile(other)).organisation).toMatchObject({
      slug: other.slug,
      name: "Andere",
      tagline: "Andere Akademie",
      published: false,
    });
  });

  it("takes a logo (checked by content) and replaces or removes it", async () => {
    const owner = await signup(ctx.app);
    expect((await uploadLogo(owner, Buffer.from("<svg onload=alert(1)>"))).statusCode).toBe(415);
    expect((await uploadLogo(owner, Buffer.alloc(2 * 1024 * 1024 + 10, 0xff))).statusCode).toBe(413);

    const first = (await uploadLogo(owner, PNG)).json<OrganisationProfileView>().organisation.logoUrl!;
    expect(first).toMatch(new RegExp(`^/v1/logos/${owner.user.tenantId}/[\\w-]+\\.png$`));
    const served = await get(first);
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("image/png");
    expect(served.rawPayload.equals(PNG)).toBe(true);

    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 1)]);
    const second = (await uploadLogo(owner, jpeg, "image/jpeg")).json<OrganisationProfileView>().organisation.logoUrl!;
    expect(second).toMatch(/\.jpg$/);
    expect((await get(first)).statusCode).toBe(404);

    expect(
      (await call(owner, "DELETE", "/v1/admin/organisation/logo")).json<OrganisationProfileView>().organisation.logoUrl,
    ).toBeNull();
    expect((await get(second)).statusCode).toBe(404);
    expect((await get("/v1/logos/../../etc/passwd")).statusCode).toBe(404);
  });

  it("shows only trainers who opted in, in the order the administrator chose", async () => {
    const owner = await signup(ctx.app);
    const anna = await addUser(ctx.app, owner, "trainer");
    const ben = await addUser(ctx.app, owner, "trainer");
    const shy = await addUser(ctx.app, owner, "trainer");
    await call(anna, "PATCH", "/v1/me/public-profile", {
      listed: true,
      listedVersion: CONSENT_TEXTS.trainer_listing.version,
      headline: "Erste Hilfe",
    });
    await call(ben, "PATCH", "/v1/me/public-profile", {
      listed: true,
      listedVersion: CONSENT_TEXTS.trainer_listing.version,
      headline: "Brandschutz",
    });

    const options = (await profile(owner)).trainerOptions.map((t) => t.id);
    expect(options.sort()).toEqual([anna.user.id, ben.user.id].sort());

    expect((await call(owner, "PATCH", "/v1/admin/organisation", { trainerIds: [shy.user.id] })).statusCode).toBe(400);
    const other = await signup(ctx.app);
    const stranger = await addUser(ctx.app, other, "trainer");
    await call(stranger, "PATCH", "/v1/me/public-profile", {
      listed: true,
      listedVersion: CONSENT_TEXTS.trainer_listing.version,
    });
    expect((await call(owner, "PATCH", "/v1/admin/organisation", { trainerIds: [stranger.user.id] })).statusCode).toBe(
      400,
    );

    const chosen = (
      await call(owner, "PATCH", "/v1/admin/organisation", { trainerIds: [ben.user.id, anna.user.id] })
    ).json<OrganisationProfileView>();
    expect(chosen.organisation.trainerIds).toEqual([ben.user.id, anna.user.id]);
    const fewer = (
      await call(owner, "PATCH", "/v1/admin/organisation", { trainerIds: [anna.user.id] })
    ).json<OrganisationProfileView>();
    expect(fewer.organisation.trainerIds).toEqual([anna.user.id]);
  });
});

describe("public organisation page", () => {
  async function offering(owner: AuthResponse & { slug: string }) {
    const trainer = await addUser(ctx.app, owner, "trainer");
    await call(trainer, "PATCH", "/v1/me/public-profile", {
      listed: true,
      listedVersion: CONSENT_TEXTS.trainer_listing.version,
      headline: "Ausbilderin",
    });
    const { course } = await draftCourse(ctx.app, owner.token, "Erste Hilfe");
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    await call(owner, "PATCH", `/v1/courses/${course.id}/settings`, { listedPublicly: true });
    await call(owner, "PATCH", "/v1/admin/organisation", { trainerIds: [trainer.user.id] });
    return { trainer, course };
  }

  it("does not exist publicly until the organisation publishes it", async () => {
    const owner = await signup(ctx.app);
    const { trainer, course } = await offering(owner);
    const urls = [
      `/v1/public/orgs/${owner.slug}`,
      `/v1/public/orgs/${owner.slug}/courses/${course.id}`,
      `/v1/public/orgs/${owner.slug}/trainers/${trainer.user.id}`,
    ];
    // Joining it with one's own account (ADR 0282) waits for it too.
    const account = await platformAccountSession(ctx, { name: "Neu", email: `neu-${owner.slug}@example.com` });
    const join = () =>
      ctx.app.inject({ method: "POST", url: `/v1/public/orgs/${owner.slug}/join`, headers: bearer(account.token) });

    for (const url of urls) expect((await get(url)).statusCode, url).toBe(404);
    expect((await join()).statusCode).toBe(404);
    // Unknown and unpublished look the same.
    expect((await get(`/v1/public/orgs/${owner.slug}`)).json().error).toBe(
      (await get("/v1/public/orgs/no-such-org")).json().error,
    );

    await call(owner, "PATCH", "/v1/admin/organisation", {
      published: true,
      legal: PAGE_TEXTS,
      tagline: "Kurse für Betriebe",
      website: "https://example.com",
    });
    for (const url of urls) expect((await get(url)).statusCode, url).toBe(200);
    // Online means: for people signed in to the platform (ADR 0337). Without a session, nothing.
    for (const url of urls) expect((await ctx.app.inject({ method: "GET", url })).statusCode, url).toBe(401);
    const page = (await get(`/v1/public/orgs/${owner.slug}`)).json<PublicCatalog>();
    expect(page.organisation).toEqual({
      slug: owner.slug,
      name: `Org ${owner.slug}`,
      logoUrl: null,
      tagline: "Kurse für Betriebe",
      about: "",
      website: "https://example.com",
      email: null,
      phone: null,
      links: [],
      legal: { imprint: { url: PAGE_TEXTS.imprint }, privacy: { url: PAGE_TEXTS.privacy } },
    });
    expect(page.trainers.map((t) => t.id)).toEqual([trainer.user.id]);
    expect((await get(`/v1/public/orgs/${owner.slug}/courses/${course.id}`)).json().organisation).toEqual({
      slug: owner.slug,
      name: `Org ${owner.slug}`,
      logoUrl: null,
    });
    expect((await join()).statusCode).toBe(201);

    await call(owner, "PATCH", "/v1/admin/organisation", { published: false });
    for (const url of urls) expect((await get(url)).statusCode, url).toBe(404);
  });

  it("never picks an unpublished organisation for the main page", async () => {
    const hidden = await signup(ctx.app);
    await offering(hidden);
    const home = await get("/v1/public/home");
    expect([200, 404]).toContain(home.statusCode); // 404: no organisation published yet
    if (home.statusCode === 200) expect(home.json<PublicCatalog>().organisation.slug).not.toBe(hidden.slug);
  });
});

describe("the organisation's own legal texts (ADR 0250)", () => {
  const POLICY = "0f6a2b5c-1d3e-4f70-8a9b-0c1d2e3f4a5b";

  it("takes a Termly policy or an own https address per document, and keeps those not sent", async () => {
    const owner = await signup(ctx.app);
    expect((await profile(owner)).organisation).toMatchObject({ legal: {}, sellsPublicly: false });
    const saved = (
      await call(owner, "PATCH", "/v1/admin/organisation", {
        legal: {
          imprint: "https://example.com/impressum",
          privacy: POLICY.toUpperCase(),
          sales: `https://app.termly.io/policy-viewer/policy.html?policyUUID=${POLICY}`,
          withdrawal: `<div name="termly-embed" data-id="${POLICY}"></div><script src="https://app.termly.io/embed-policy.min.js"></script>`,
          terms: "https://example.com/agb?id=" + POLICY,
        },
      })
    ).json<OrganisationProfileView>();
    expect(saved.organisation.legal).toEqual({
      imprint: { url: "https://example.com/impressum" },
      privacy: { termlyId: POLICY },
      sales: { termlyId: POLICY },
      withdrawal: { termlyId: POLICY },
      // An address elsewhere stays an address, even with an id in it.
      terms: { url: "https://example.com/agb?id=" + POLICY },
    });

    const changed = (
      await call(owner, "PATCH", "/v1/admin/organisation", {
        legal: { terms: null, imprint: "https://example.com/imprint" },
      })
    ).json<OrganisationProfileView>();
    expect(changed.organisation.legal).toEqual({
      imprint: { url: "https://example.com/imprint" },
      privacy: { termlyId: POLICY },
      sales: { termlyId: POLICY },
      withdrawal: { termlyId: POLICY },
    });
    // Saving other fields leaves them alone.
    expect(
      (await call(owner, "PATCH", "/v1/admin/organisation", { tagline: "Neu" })).json<OrganisationProfileView>()
        .organisation.legal.privacy,
    ).toEqual({ termlyId: POLICY });
  });

  it("refuses what is neither an https address nor a Termly policy", async () => {
    const owner = await signup(ctx.app);
    for (const raw of [
      "http://example.com/impressum",
      "javascript:alert(1)",
      "Impressum folgt",
      "data:text/html,<b>",
    ]) {
      const res = await call(owner, "PATCH", "/v1/admin/organisation", { legal: { imprint: raw } });
      expect(res.statusCode, raw).toBe(400);
      expect(res.json().error, raw).toBe("legal_source_invalid");
    }
    expect(
      (await call(owner, "PATCH", "/v1/admin/organisation", { legal: { cookies: "https://example.com" } })).statusCode,
    ).toBe(400);
    expect((await profile(owner)).organisation.legal).toEqual({});
  });

  it("shows them on the public page and with a paid course, the organisation as seller", async () => {
    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token, "Erste Hilfe");
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    await call(owner, "PATCH", `/v1/courses/${course.id}/settings`, {
      listedPublicly: true,
      priceCents: 4900,
      currency: "eur",
      access: "restricted",
    });
    await call(owner, "PATCH", "/v1/admin/organisation", {
      published: true,
      // A page that sells needs all four of a seller's texts (ADR 0485).
      legal: { ...LEGAL_TEXTS, privacy: POLICY, sales: "https://example.com/agb" },
    });
    expect((await profile(owner)).organisation.sellsPublicly).toBe(true);

    const legal = {
      imprint: { url: LEGAL_TEXTS.imprint },
      privacy: { termlyId: POLICY },
      sales: { url: "https://example.com/agb" },
      withdrawal: { url: LEGAL_TEXTS.withdrawal },
    };
    expect((await get(`/v1/public/orgs/${owner.slug}`)).json<PublicCatalog>().organisation.legal).toEqual(legal);
    const detail = (await get(`/v1/public/orgs/${owner.slug}/courses/${course.id}`)).json<PublicCourseDetail>();
    expect(detail).toMatchObject({ seller: "organisation", legal });
  });
});

describe("platform start page", () => {
  const orgs = async (query: string) =>
    (await get(`/v1/public/organisations${query}`)).json<PublicPage<OrganisationCard>>();
  const courses = async (query: string) => (await get(`/v1/public/courses${query}`)).json<PublicPage<PlatformCourse>>();

  async function listed(owner: AuthResponse, title: string) {
    const { course } = await draftCourse(ctx.app, owner.token, title);
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    await call(owner, "PATCH", `/v1/courses/${course.id}/settings`, { listedPublicly: true });
    return course;
  }

  it("lists only published organisations and their public courses, searchable and in pages", async () => {
    const tag = uniqueSlug("dir");
    const shown = await signup(ctx.app, `${tag}-a`);
    const hidden = await signup(ctx.app, `${tag}-b`);
    await publishOrganisation(ctx.app, shown);
    await call(shown, "PATCH", "/v1/admin/organisation", { tagline: "Brandschutz 100% praxisnah" });
    const offered = await listed(shown, `Kurs ${tag} offen`);
    const { course: internal } = await draftCourse(ctx.app, shown.token, `Kurs ${tag} intern`);
    await call(shown, "POST", `/v1/courses/${internal.id}/publish`);
    await listed(hidden, `Kurs ${tag} versteckt`);

    const found = await orgs(`?q=${tag}`);
    expect(found).toEqual({
      items: [
        {
          slug: shown.slug,
          name: `Org ${shown.slug}`,
          logoUrl: null,
          tagline: "Brandschutz 100% praxisnah",
          courseCount: 1,
        },
      ],
      total: 1,
      next: null,
    });
    expect((await orgs("?q=praxisnah")).items.map((o) => o.slug)).toContain(shown.slug);
    // Wildcards are searched for literally.
    expect((await orgs(`?q=${encodeURIComponent("100%")}`)).items.map((o) => o.slug)).toContain(shown.slug);
    expect((await orgs(`?q=${encodeURIComponent("%%_%")}`)).total).toBe(0);

    const list = await courses(`?q=${tag}`);
    expect(list.items.map((c) => c.id)).toEqual([offered.id]);
    expect(list.items[0]).toMatchObject({
      title: `Kurs ${tag} offen`,
      lessons: 1,
      organisation: { slug: shown.slug, name: `Org ${shown.slug}`, logoUrl: null },
    });
    // Search also finds a provider's courses by the provider's name.
    expect((await courses(`?q=${encodeURIComponent(`Org ${shown.slug}`)}`)).items.map((c) => c.id)).toEqual([
      offered.id,
    ]);

    const platform = (await get("/v1/public/platform")).json<PublicPlatform>();
    expect(platform.catalogOrg).toBeNull();
    expect(platform.organisations.items.map((o) => o.slug)).not.toContain(hidden.slug);
    expect(platform.courses.items.every((c) => c.organisation.slug !== hidden.slug)).toBe(true);

    await call(shown, "PATCH", "/v1/admin/organisation", { published: false });
    expect((await orgs(`?q=${tag}`)).total).toBe(0);
    expect((await courses(`?q=${tag}`)).total).toBe(0);
  });

  it("pages through long lists and refuses bad paging", async () => {
    const tag = uniqueSlug("page");
    for (let i = 0; i < 13; i++) {
      const o = await signup(ctx.app, `${tag}-${String(i).padStart(2, "0")}`);
      await publishOrganisation(ctx.app, o);
    }
    const first = await orgs(`?q=${tag}`);
    expect(first.items).toHaveLength(12);
    expect(first).toMatchObject({ total: 13, next: 12 });
    const second = await orgs(`?q=${tag}&offset=12`);
    expect(second).toMatchObject({ total: 13, next: null });
    expect(second.items.map((o) => o.slug)).toEqual([`${tag}-12`]);
    expect((await get("/v1/public/organisations?offset=-1")).statusCode).toBe(400);
    expect((await get(`/v1/public/courses?q=${"x".repeat(101)}`)).statusCode).toBe(400);
  });
});
