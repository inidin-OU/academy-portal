import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, OrganisationContractsView } from "@academy/contracts";
import { addUser, bearer, createTestApp, setMarketplace, signup, type TestContext } from "./helpers.js";
import { signerAccepted, signerAtSignup, signerParts } from "../src/modules/organisation/contracts.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await setMarketplace(ctx, { enabled: false });
  await ctx.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const URL = "/v1/admin/organisation/contracts";
const of = (v: OrganisationContractsView, kind: "terms" | "dpa") => v.contracts.find((c) => c.kind === kind)!;

const details = {
  legalName: "Sunrise Training GmbH",
  address: "Hauptstraße 1\n10115 Berlin\nGermany",
  registrationNumber: "HRB 12345",
  vatNumber: "DE123456789",
  representativeName: "Ada Lovelace",
  representativeRole: "Managing director",
  privacyContactName: "Grace Hopper",
  privacyContactEmail: "privacy@sunrise.test",
  instructionContacts: [{ name: "Data team", email: "data@sunrise.test" }],
};

describe("the organisation's contracts (ADR 0257, 0260)", () => {
  it("reads who accepted back in parts, also with commas in the name, and leaves other texts alone", () => {
    expect(signerParts(signerAtSignup("Lovelace, Ada", "ada@example.test"))).toEqual({
      who: "Lovelace, Ada",
      email: "ada@example.test",
      atSignup: true,
    });
    expect(signerParts(signerAccepted("Ada Lovelace, CEO, founder", "ada@example.test"))).toEqual({
      who: "Ada Lovelace, CEO, founder",
      email: "ada@example.test",
      atSignup: false,
    });
    expect(signerParts("Ada Lovelace")).toBeNull();
  });

  it("are accepted with the organisation when its owner says so at sign-up", async () => {
    const owner = await signup(ctx.app);
    const view = (await call(owner, "GET", URL)).json<OrganisationContractsView>();
    expect(of(view, "terms").accepted).toMatchObject({
      version: of(view, "terms").version,
      signer: expect.stringContaining("when creating the organisation"),
    });
    // In parts too, so the page names them in the reader's language.
    expect(of(view, "terms").accepted!.signedBy).toEqual({
      who: expect.any(String),
      email: owner.user.email,
      atSignup: true,
    });
    expect(of(view, "terms").accepted!.signer).toBe(
      signerAtSignup(of(view, "terms").accepted!.signedBy!.who, owner.user.email),
    );
    expect(of(view, "dpa").accepted).toMatchObject({ version: of(view, "dpa").version });
    const [row] = await ctx.services.sql<{ controller: { legalName: string } }[]>`
      select controller from organisation_contracts where tenant_id = ${owner.user.tenantId} and kind = 'terms'`;
    expect(row!.controller.legalName).toBe(`Org ${owner.slug}`);
  });

  it("are suggested, completed and accepted one by one by a global administrator, and kept as accepted", async () => {
    const owner = await signup(ctx.app, undefined, { acceptTerms: false });
    const first = (await call(owner, "GET", URL)).json<OrganisationContractsView>();
    expect(first).toMatchObject({ saved: false, canAccept: true });
    expect(first.contracts.map((c) => [c.kind, c.accepted])).toEqual([
      ["terms", null],
      ["dpa", null],
    ]);
    expect(first.details.legalName).toBe(`Org ${owner.slug}`);
    expect(first.provider.legalName).not.toBe("");
    expect(of(first, "terms").sections.map((s) => s.title)).toContain("§ 11 Data export and switching (Data Act)");
    expect(of(first, "dpa").sections.map((s) => s.title)).toContain("§ 8 Sub-processors");

    const terms = of(first, "terms").version;
    expect(
      (await call(owner, "POST", `${URL}/terms/accept`, { version: terms, confirm: true, business: true })).json()
        .error,
    ).toBe("contract_details_missing");
    expect(
      (await call(owner, "PUT", `${URL}/details`, { ...details, privacyContactEmail: "no address" })).statusCode,
    ).toBe(400);
    const saved = (await call(owner, "PUT", `${URL}/details`, details)).json<OrganisationContractsView>();
    expect(saved).toMatchObject({
      saved: true,
      organisation: { legalName: "Sunrise Training GmbH", registrationNumber: "HRB 12345" },
    });
    expect(JSON.stringify(of(saved, "dpa").sections)).toContain("Data team (data@sunrise.test)");
    expect(JSON.stringify(of(saved, "terms").sections)).toContain("Sunrise Training GmbH");

    // Only the version shown, only by a global administrator, the Terms only as a business.
    expect(
      (await call(owner, "POST", `${URL}/terms/accept`, { version: "1999-1", confirm: true, business: true })).json()
        .error,
    ).toBe("contract_version_changed");
    expect((await call(owner, "POST", `${URL}/terms/accept`, { version: terms, confirm: true })).json().error).toBe(
      "business_required",
    );
    const admin = await addUser(ctx.app, owner, "org_admin");
    expect((await call(admin, "GET", URL)).json().canAccept).toBe(false);
    expect(
      (await call(admin, "POST", `${URL}/terms/accept`, { version: terms, confirm: true, business: true })).statusCode,
    ).toBe(403);
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await call(trainer, "GET", URL)).statusCode).toBe(403);

    const accepted = (
      await call(owner, "POST", `${URL}/terms/accept`, { version: terms, confirm: true, business: true })
    ).json<OrganisationContractsView>();
    expect(of(accepted, "terms").accepted).toMatchObject({
      version: terms,
      signer: expect.stringContaining("Ada Lovelace, Managing director"),
    });
    expect(of(accepted, "terms").accepted!.signedBy).toMatchObject({
      who: "Ada Lovelace, Managing director",
      atSignup: false,
    });
    expect(of(accepted, "dpa").accepted).toBeNull();
    expect(
      (await call(owner, "POST", `${URL}/terms/accept`, { version: terms, confirm: true, business: true })).json()
        .error,
    ).toBe("contract_already_accepted");
    const dpa = of(accepted, "dpa").version;
    expect(
      of(
        (
          await call(owner, "POST", `${URL}/dpa/accept`, { version: dpa, confirm: true })
        ).json<OrganisationContractsView>(),
        "dpa",
      ).accepted,
    ).toMatchObject({ version: dpa });

    // Later changes of the details leave the accepted versions as they were.
    await call(owner, "PUT", `${URL}/details`, { ...details, legalName: "Sunrise Academy GmbH" });
    const rows = await ctx.services.sql<{ kind: string; controller: { legalName: string }; textSha256: string }[]>`
      select kind, controller, text_sha256 from organisation_contracts where tenant_id = ${owner.user.tenantId} order by kind`;
    expect(rows.map((r) => [r.kind, r.controller.legalName])).toEqual([
      ["dpa", "Sunrise Training GmbH"],
      ["terms", "Sunrise Training GmbH"],
    ]);
    expect(rows[0]!.textSha256).toMatch(/^[0-9a-f]{64}$/);

    const pdf = await call(owner, "GET", `${URL}/terms/document.pdf?version=${terms}`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.headers["content-disposition"]).toContain(`terms-for-organisations-${terms}.pdf`);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    expect((await call(owner, "GET", `${URL}/dpa/document.pdf?version=1999-1`)).statusCode).toBe(404);

    const actions = (
      await ctx.services.sql<
        { action: string }[]
      >`select action from audit_log where tenant_id = ${owner.user.tenantId} and action like 'contract.%'`
    ).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["contract.details_saved", "contract.accepted"]));
  });

  it("gives drafts before anything is accepted, and keeps organisations apart", async () => {
    const owner = await signup(ctx.app, undefined, { acceptTerms: false });
    const draft = await call(owner, "GET", `${URL}/dpa/document.pdf`);
    expect(draft.statusCode).toBe(200);
    expect(draft.headers["content-disposition"]).toContain("data-processing-agreement-");
    expect(draft.headers["content-disposition"]).toContain("-draft.pdf");
    const other = await signup(ctx.app, undefined, { acceptTerms: false });
    await call(owner, "PUT", `${URL}/details`, details);
    expect((await call(other, "GET", URL)).json().saved).toBe(false);
  });

  it("lets an organisation sell through the marketplace only once it has accepted the Terms", async () => {
    await setMarketplace(ctx, { enabled: true, allowOwn: true, allowMarketplace: true });
    const owner = await signup(ctx.app, undefined, { acceptTerms: false });
    const route = (u: AuthResponse) => call(u, "PUT", "/v1/admin/payments/route", { route: "marketplace" });
    expect((await route(owner)).json().error).toBe("terms_required");
    await call(owner, "PUT", `${URL}/details`, details);
    const version = of((await call(owner, "GET", URL)).json<OrganisationContractsView>(), "terms").version;
    await call(owner, "POST", `${URL}/terms/accept`, { version, confirm: true, business: true });
    expect((await route(owner)).statusCode).toBe(200);
    // Choosing its own account never needed them.
    const own = await signup(ctx.app, undefined, { acceptTerms: false });
    expect((await call(own, "PUT", "/v1/admin/payments/route", { route: "own" })).statusCode).toBe(200);
  });
});
