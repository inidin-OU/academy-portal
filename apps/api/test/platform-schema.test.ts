import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { duplicatePlatformTables, PLATFORM_TABLES } from "../src/db/platform-tables.js";
import { createTestApp, signup, withPlatformSchema, type TestContext } from "./helpers.js";

// The operator's tables are the admin console's, in its schema `platform` on a server after the move (ADR 0449);
// in the tests they stay in `public`, as on an installation before it. Migration 0547 fixed a trigger whose fixed
// search_path named `public` only: it worked in every test and failed on the server.

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

describe("the operator's tables in the schema platform (ADR 0449)", () => {
  it("are found by every function of the portal that sets its own search path", async () => {
    // A function with `set search_path` sees only the schemas it names, not the session's `public, platform`.
    const fixed = await ctx.services.sql<{ name: string; source: string; config: string }[]>`
      select p.proname as name, p.prosrc as source, array_to_string(p.proconfig, ' ') as config
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and exists (
        select 1 from unnest(p.proconfig) c where c like 'search_path=%' and c not like '%platform%')`;
    const blind = fixed
      .filter((f) => PLATFORM_TABLES.some((t) => new RegExp(`\\b${t}\\b`).test(f.source)))
      .map((f) => `${f.name} (${f.config})`);
    expect(blind).toEqual([]);
  });

  it("are used where the console keeps them: settings, and the trigger of a corrective commission invoice", async () => {
    const { sql } = ctx.services;
    const owner = await signup(ctx.app);
    await withPlatformSchema(sql, async () => {
      expect((await sql`select to_regclass('public.platform_settings') is null as gone`)[0]).toEqual({ gone: true });
      expect((await ctx.app.inject({ method: "GET", url: "/v1/auth/methods" })).statusCode).toBe(200);
      // The trigger of migration 0547 reads platform_settings for a corrective invoice.
      const [first] = await sql<{ id: string }[]>`
        insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency, issued_at, period_start, period_end)
        values (${owner.user.tenantId}, '2026-11-01', ${`COM-P-${randomUUID().slice(0, 8)}`}, 100, 0, 0, 'eur',
                '2026-12-01T08:00:00Z', '2026-10-31T23:00:00Z', '2026-11-30T23:00:00Z') returning id`;
      const [correction] = await sql<{ id: string }[]>`
        insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency, issued_at, period_start, period_end, corrects_id)
        values (${owner.user.tenantId}, '2026-11-01', ${`COM-P-${randomUUID().slice(0, 8)}`}, 20, 0, 0, 'eur',
                '2026-12-02T08:00:00Z', '2026-10-31T23:00:00Z', '2026-11-30T23:00:00Z', ${first!.id}) returning id`;
      expect(correction?.id).toBeTruthy();
      expect(await duplicatePlatformTables(sql)).toEqual([]);
    });
    expect((await sql`select to_regclass('public.platform_settings') is not null as back`)[0]).toEqual({ back: true });
  });

  it("in both schemas at once: named at /readyz, which stays ready", async () => {
    const { sql } = ctx.services;
    await sql`create table platform.beta_codes (like public.beta_codes)`;
    try {
      expect(await duplicatePlatformTables(sql)).toEqual(["beta_codes"]);
      const res = await ctx.app.inject({ method: "GET", url: "/readyz" });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({
        status: "ready",
        warnings: ["platform_tables_in_both_schemas: beta_codes"],
      });
    } finally {
      await sql`drop table platform.beta_codes`;
    }
    expect((await ctx.app.inject({ method: "GET", url: "/readyz" })).json().warnings).toBeUndefined();
  });
});
