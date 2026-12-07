import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { withTenant } from "../src/db/client.js";
import type { StripeConfig } from "../src/payments/stripe.js";
import { vatNoteOf, vatOfPlatform, vatOfRates, vatOfStripeSettings, type RateRow } from "../src/payments/vat-note.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

/** What a seller's prices say about VAT (ADR 0287), for every way it can have set up tax. */

const r = (country: string, kind: string, rateBps: number, note: string | null = null): RateRow => ({
  country,
  kind,
  rateBps,
  note,
});
const included = { mode: "included", reason: null };
const byCountry = { mode: "included_by_country", reason: null };
const none = (reason: string | null = null) => ({ mode: "none", reason });

describe("the VAT of a table of rates", () => {
  it("is none without rates: Academy then charges none", () => {
    expect(vatOfRates([], "course")).toEqual(none());
  });
  it("is none when every rate a buyer can get is 0, with the rates' note (the one for any other country first)", () => {
    expect(vatOfRates([r("DE", "*", 0, "Kleinunternehmer"), r("*", "*", 0, "Not VAT registered")], "course")).toEqual(
      none("Not VAT registered"),
    );
    expect(vatOfRates([r("DE", "course", 0, "  Exempt  "), r("*", "*", 0)], "course")).toEqual(none("Exempt"));
    expect(vatOfRates([r("*", "*", 0, "  ")], "live")).toEqual(none());
  });
  it("is included at one rate everywhere, and by country when the rates differ", () => {
    expect(vatOfRates([r("*", "*", 1900)], "course")).toEqual(included);
    expect(vatOfRates([r("DE", "*", 1900), r("*", "*", 1900)], "course")).toEqual(included);
    expect(vatOfRates([r("DE", "*", 1900), r("*", "*", 2000)], "course")).toEqual(byCountry);
    // A country with a rate only for its own country, none for any other: 0 elsewhere.
    expect(vatOfRates([r("EE", "course", 2400)], "course")).toEqual(byCountry);
    expect(vatOfRates([r("MT", "course", 0), r("*", "*", 1800)], "course")).toEqual(byCountry);
  });
  it("counts only the rates for the kind of sale", () => {
    const rows = [r("*", "*", 1900), r("DE", "live", 700)];
    expect(vatOfRates(rows, "course")).toEqual(included);
    expect(vatOfRates(rows, "live")).toEqual(byCountry);
    // The commission's rate is no buyer's.
    expect(vatOfRates([r("*", "commission", 2000)], "mentoring")).toEqual(none());
    expect(vatOfRates([r("*", "commission", 2000), r("*", "mentoring", 2000)], "mentoring")).toEqual(included);
  });
});

describe("the VAT of the organisation's own Stripe and of the platform's", () => {
  it("is none as a small business, with its reason, by country with Stripe Tax, else included", () => {
    expect(vatOfStripeSettings(undefined)).toEqual(included);
    expect(vatOfStripeSettings({ smallBusiness: false, automaticTax: false, vatNote: "ignored" })).toEqual(included);
    expect(vatOfStripeSettings({ smallBusiness: false, automaticTax: true, vatNote: null })).toEqual(byCountry);
    expect(
      vatOfStripeSettings({ smallBusiness: true, automaticTax: false, vatNote: " Steuerbefreit nach § 19 UStG " }),
    ).toEqual(none("Steuerbefreit nach § 19 UStG"));
    expect(vatOfStripeSettings({ smallBusiness: true, automaticTax: false, vatNote: "" })).toEqual(none());
  });
  it("is by country with the platform's Stripe Tax, else included", () => {
    expect(vatOfPlatform({ stripe: null })).toEqual(included);
    expect(vatOfPlatform({ stripe: { automaticTax: false } as StripeConfig })).toEqual(included);
    expect(vatOfPlatform({ stripe: { automaticTax: true } as StripeConfig })).toEqual(byCountry);
  });
});

describe("the VAT a seller's prices say, from its settings", () => {
  let ctx: TestContext;
  let saved: { marketplace: Record<string, unknown>; rates: RateRow[] };
  const taxed = { stripe: { automaticTax: true } as StripeConfig };
  const untaxed = { stripe: { automaticTax: false } as StripeConfig };

  beforeAll(async () => {
    ctx = await createTestApp();
    const [m] = await ctx.services.sql<
      Record<string, unknown>[]
    >`select enabled, allow_own, allow_marketplace, sale_model, providers, invoicing from platform_marketplace`;
    saved = {
      marketplace: m!,
      rates: await ctx.services.sql<RateRow[]>`select country, kind, rate_bps, note from marketplace_tax_rates`,
    };
  }, 120000);
  afterAll(async () => {
    // The platform's settings are shared with the other test files: as they were.
    const m = saved.marketplace;
    await ctx.services
      .sql`update platform_marketplace set enabled = ${m.enabled as boolean}, allow_own = ${m.allowOwn as boolean}, allow_marketplace = ${m.allowMarketplace as boolean},
      sale_model = ${(m.saleModel as string | null) ?? null}, providers = ${m.providers as string[]}::text[], invoicing = ${m.invoicing as string}`;
    await platformRates(saved.rates);
    await ctx.close();
  });

  async function platformRates(rows: RateRow[]) {
    await ctx.services.sql.begin(async (tx) => {
      await tx`delete from marketplace_tax_rates`;
      for (const x of rows)
        await tx`insert into marketplace_tax_rates (country, kind, rate_bps, note) values (${x.country}, ${x.kind}, ${x.rateBps}, ${x.note})`;
    });
  }
  const ownRates = (o: AuthResponse, rows: RateRow[]) =>
    withTenant(ctx.services.sql, { tenantId: o.user.tenantId }, async (tx) => {
      await tx`delete from organisation_tax_rates`;
      for (const x of rows)
        await tx`insert into organisation_tax_rates (tenant_id, country, kind, rate_bps, note) values (${o.user.tenantId}, ${x.country}, ${x.kind}, ${x.rateBps}, ${x.note})`;
    });
  const payments = (
    o: AuthResponse,
    row: {
      route?: "own" | "marketplace" | null;
      ownProvider?: string;
      saleModel?: "agency" | "resale" | null;
      providers?: string[] | null;
      connected?: boolean;
    },
  ) => ctx.services.sql`
    insert into organisation_payments (tenant_id, route, own_provider, sale_model, providers, stripe_connected_account, stripe_connected_status)
    values (${o.user.tenantId}, ${row.route ?? null}, ${row.ownProvider ?? "stripe"}, ${row.saleModel ?? null}, ${row.providers ?? null}::text[],
            ${row.connected ? "acct_vat" : null}, ${row.connected ? ctx.services.sql.json({ charges: true }) : null})
    on conflict (tenant_id) do update set route = excluded.route, own_provider = excluded.own_provider, sale_model = excluded.sale_model, providers = excluded.providers,
      stripe_connected_account = excluded.stripe_connected_account, stripe_connected_status = excluded.stripe_connected_status`;
  const marketplace = (m: { enabled: boolean; invoicing: "stripe" | "academy" }) => ctx.services.sql`
    update platform_marketplace set enabled = ${m.enabled}, allow_own = true, allow_marketplace = true, invoicing = ${m.invoicing}`;
  const vat = (
    o: AuthResponse,
    kind: "course" | "live" | "mentoring" = "course",
    own?: boolean,
    config: { stripe: StripeConfig | null } = untaxed,
  ) => vatNoteOf(ctx.services.sql, config, { tenantId: o.user.tenantId, kind, ...(own ? { own } : {}) });

  it("on its own Stripe: none as a small business with its reason, by country with Stripe Tax", async () => {
    await marketplace({ enabled: false, invoicing: "stripe" });
    const o = await signup(ctx.app);
    expect(await vat(o)).toEqual(included);
    await ctx.services
      .sql`insert into payment_settings (tenant_id, secret_key, webhook_secret, key_hint, small_business, vat_note)
      values (${o.user.tenantId}, 'sealed', 'sealed', 'sk_test_…1234', true, 'Steuerbefreit nach § 19 UStG')`;
    expect(await vat(o, "live")).toEqual(none("Steuerbefreit nach § 19 UStG"));
    await ctx.services
      .sql`update payment_settings set small_business = false, automatic_tax = true where tenant_id = ${o.user.tenantId}`;
    expect(await vat(o, "mentoring")).toEqual(byCountry);
    // The rates don't count on Stripe: Stripe calculates.
    await ownRates(o, [r("*", "*", 0, "ignored")]);
    expect(await vat(o)).toEqual(byCountry);
  });

  it("on its own Mollie, Viva or Adyen: its own rates, else the platform's; none where it charges no VAT as a seller", async () => {
    await marketplace({ enabled: false, invoicing: "stripe" });
    const o = await signup(ctx.app);
    await payments(o, { ownProvider: "mollie" });
    // Small business on Stripe doesn't count here: Academy invoices with the rates.
    await ctx.services
      .sql`insert into payment_settings (tenant_id, secret_key, webhook_secret, key_hint, small_business) values (${o.user.tenantId}, 'sealed', 'sealed', 'sk_test_…1234', true)`;
    await platformRates([r("*", "*", 2000), r("*", "commission", 2000)]);
    expect(await vat(o)).toEqual(included);
    await platformRates([r("DE", "*", 1900), r("*", "*", 2000)]);
    expect(await vat(o, "live")).toEqual(byCountry);
    await ownRates(o, [r("*", "*", 0, "Not registered for VAT")]);
    expect(await vat(o)).toEqual(none("Not registered for VAT"));
    await ownRates(o, [r("*", "*", 2200)]);
    expect(await vat(o)).toEqual(included);
    await payments(o, { ownProvider: "viva" });
    await ownRates(o, [r("*", "*", 2200), r("EE", "course", 2400)]);
    expect(await vat(o)).toEqual(byCountry);
    expect(await vat(o, "mentoring")).toEqual(included);
    await withTenant(
      ctx.services.sql,
      { tenantId: o.user.tenantId },
      (tx) =>
        tx`insert into marketplace_sellers (tenant_id, charges_vat, vat_note, updated_by) values (${o.user.tenantId}, false, 'Exempt under Art. 287', ${o.user.id})`,
    );
    expect(await vat(o)).toEqual(none("Exempt under Art. 287"));
  });

  it("on the marketplace: the platform's Stripe Tax where Stripe invoices, its rates where Academy does", async () => {
    await marketplace({ enabled: true, invoicing: "stripe" });
    await platformRates([r("*", "*", 0, "Platform note")]);
    const o = await signup(ctx.app);
    await payments(o, { route: "marketplace", saleModel: "resale", providers: ["stripe"] });
    expect(await vat(o, "course", false, taxed)).toEqual(byCountry);
    expect(await vat(o, "course", false, untaxed)).toEqual(included);
    // As agency on its connected account Stripe calculates no tax; without one the platform's account charges, with its Stripe Tax.
    await payments(o, { route: "marketplace", saleModel: "agency", providers: ["stripe"] });
    expect(await vat(o, "course", false, taxed)).toEqual(byCountry);
    await payments(o, { route: "marketplace", saleModel: "agency", providers: ["stripe"], connected: true });
    expect(await vat(o, "course", false, taxed)).toEqual(included);
    // Academy invoices: the platform's rates as reseller, the organisation's own first as agency.
    await marketplace({ enabled: true, invoicing: "academy" });
    await ownRates(o, [r("DE", "*", 1900), r("*", "*", 2000)]);
    expect(await vat(o, "course", false, taxed)).toEqual(byCountry);
    await payments(o, { route: "marketplace", saleModel: "resale", providers: ["stripe"] });
    expect(await vat(o, "course", false, taxed)).toEqual(none("Platform note"));
    // A sale always on its own account (course bundles, payment on invoice) follows its own Stripe instead.
    expect(await vat(o, "course", true, taxed)).toEqual(included);
  });

  it("for the platform's own sales: its Stripe Tax", async () => {
    expect(await vatNoteOf(ctx.services.sql, taxed, "platform")).toEqual(byCountry);
    expect(await vatNoteOf(ctx.services.sql, { stripe: null }, "platform")).toEqual(included);
  });
});
