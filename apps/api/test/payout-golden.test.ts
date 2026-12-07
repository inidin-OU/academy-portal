import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordDispute, recordRefund, recordSale } from "../src/payments/marketplace-balances.js";
import { releaseRun } from "../src/payments/marketplace-runs.js";
import { RUN_PROVIDERS } from "./prepare-run.js";
import { createTestApp, type TestContext } from "./helpers.js";

/**
 * The portal's side of the golden payout fixture (ADR 0469): the same file the console's test runs
 * (apps/api/test/fixtures/payout-golden.json). Sales become balance entries through the portal's own
 * recordSale, recordRefund and recordDispute; the entries must be exactly the fixture's; a run of
 * each provider, as the console prepares it (the fixture's `prepared` half; the console's test proves
 * its own preparation reaches it), is released exactly as the fixture says. The portal only
 * executes runs, so this is its half: balance entries, release, the payers' outcomes.
 */

interface Org {
  key: string;
  model?: "agency" | "resale";
  sales: { gross: number; tax: number; held?: boolean }[];
  refunds?: { sale: number; total: number }[];
  disputes?: { sale: number; amount: number; fee: number }[];
}
interface Expected {
  amount: number;
  status: string;
  withheld: string[];
}
interface After {
  status: string;
  amount: number;
  reason: string | null;
  ref: string | null;
  after: [string, number][];
  balance: number;
}
const golden = JSON.parse(readFileSync(new URL("./fixtures/payout-golden.json", import.meta.url), "utf8")) as {
  settings: Record<string, string | number>;
  orgs: Org[];
  entries: Record<string, Record<string, unknown>[]>;
  pay: { partial: { amount: number; paid: number }; refused: { amount: number; message: string } };
  cases: Record<string, { prepared: Record<string, Expected>; released: Record<string, After> | "paid" }>;
  paidRelease: Record<string, After | string>;
};

let ctx: TestContext;
let n = 0;
const sql = () => ctx.services.sql;

beforeAll(async () => {
  ctx = await createTestApp({ webUrl: "https://academy.example.com" });
  const s = golden.settings;
  await sql()`update platform_marketplace set enabled = true, allow_own = true, allow_marketplace = true, sale_model = ${s.saleModel as string},
    hold_days = ${s.holdDays as number}, payout_minimum_cents = ${s.minimumCents as number}, commission_bps = ${s.commissionBps as number},
    commission_fixed_cents = ${s.commissionFixedCents as number}, statements = ${s.statements as string}, refund_commission = ${s.refundCommission as string},
    dispute_costs_by = ${s.disputeCostsBy as string}, payout_interval = 'monthly', payout_release = 'approval',
    providers = ${[...RUN_PROVIDERS]}::text[], seller_required = array['legal_name', 'address', 'country', 'tax_number', 'iban']::text[]`;
}, 120000);
afterAll(async () => {
  await ctx?.close();
});

/** Seeds the fixture's organisations with their sales, refunds and disputes; returns tenant ids by key. */
async function seed(): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  const stamp = `${Date.now()}-${++n}`;
  for (const o of golden.orgs) {
    const slug = `golden-${o.key}-${stamp}`;
    const [t] = await sql()<
      { id: string }[]
    >`insert into tenants (slug, name) values (${slug}, ${`Golden ${o.key}`}) returning id`;
    const tenantId = t!.id;
    ids.set(o.key, tenantId);
    const [u] = await sql()<
      { id: string }[]
    >`insert into users (tenant_id, email, name, roles) values (${tenantId}, ${`admin@${slug}.test`}, 'Ada Admin', '{org_admin}') returning id`;
    const [c] = await sql()<
      { id: string }[]
    >`insert into courses (tenant_id, slug, title, created_by) values (${tenantId}, 'golden-course', 'Golden course', ${u!.id}) returning id`;
    const orders: string[] = [];
    for (const s of o.sales) {
      const paidAt = new Date(Date.now() + (s.held ? 30 * 86_400_000 : -3_600_000));
      const [row] = await sql()<{ id: string }[]>`
        insert into orders (tenant_id, course_id, amount_cents, tax_cents, currency, status, paid_at, stripe_account, sale_model, commission_bps, commission_fixed_cents)
        values (${tenantId}, ${c!.id}, ${s.gross}, ${s.tax}, 'eur', 'paid', ${paidAt}, 'platform', ${o.model ?? "resale"},
                ${golden.settings.commissionBps as number}, ${golden.settings.commissionFixedCents as number}) returning id`;
      orders.push(row!.id);
      await recordSale(sql(), row!.id);
    }
    for (const r of o.refunds ?? []) await recordRefund(sql(), orders[r.sale]!, r.total);
    for (const d of o.disputes ?? [])
      await recordDispute(
        sql(),
        orders[d.sale]!,
        { id: `dp_${stamp}_${o.key}`, amountCents: d.amount, feeCents: d.fee },
        false,
      );
  }
  return ids;
}

/** An organisation's balance entries as the fixture states them. */
async function entriesOf(tenantId: string) {
  const rows = await sql()<
    { kind: string; gross: number; tax: number; net: number; commission: number; share: number; held: boolean }[]
  >`select kind, gross_cents as gross, tax_cents as tax, net_cents as net, commission_cents as commission, share_cents as share, available_at > now() as held
    from marketplace_entries where tenant_id = ${tenantId}`;
  return rows.map((r) => ({ ...r })).sort((a, b) => a.kind.localeCompare(b.kind) || a.share - b.share);
}
const sorted = (rows: Record<string, unknown>[]) =>
  [...rows].sort((a, b) => String(a.kind).localeCompare(String(b.kind)) || Number(a.share) - Number(b.share));

describe("the portal against the golden payout fixture", () => {
  it("records the fixture's sales, refunds and disputes as exactly the fixture's balance entries", async () => {
    const ids = await seed();
    for (const [key, tenantId] of ids) {
      expect(await entriesOf(tenantId), key).toEqual(sorted(golden.entries[key]!));
    }
  });

  for (const provider of RUN_PROVIDERS) {
    it(`releases the ${provider} run the console prepares with exactly the fixture's outcome`, async () => {
      const ids = await seed();
      // No run of this provider may wait: one open run per provider.
      await sql()`update marketplace_payout_runs set status = 'cancelled', cancelled_at = now() where provider = ${provider} and status = 'prepared'`;
      // The portal no longer prepares a run (ADR 0469): the console does, and its test proves it
      // prepares exactly the fixture's payouts. Here the run is that, as the console writes it.
      const expected = golden.cases[provider]!;
      const [run] = await sql()<
        { id: string }[]
      >`insert into marketplace_payout_runs (provider, cutoff, prepared_by) values (${provider}, now(), null) returning id`;
      const runId = run!.id;
      for (const [key, p] of Object.entries(expected.prepared))
        await sql()`insert into marketplace_payouts (run_id, tenant_id, amount_cents, currency, status, withheld)
          values (${runId}, ${ids.get(key)!}, ${p.amount}, 'eur', ${p.status}, ${p.withheld}::text[])`;

      const { partial, refused } = golden.pay;
      await releaseRun(
        sql(),
        runId,
        null,
        provider === "manual"
          ? undefined
          : async (p) => {
              if (p.amountCents === refused.amount) throw new Error(refused.message);
              if (p.amountCents === partial.amount) return { ref: `ref-${p.amountCents}`, paidCents: partial.paid };
              return `ref-${p.amountCents}`;
            },
      );
      const wanted = (expected.released === "paid" ? golden.paidRelease : expected.released) as Record<string, After>;
      for (const [key, after] of Object.entries(wanted)) {
        if (key === "note") continue;
        const tenantId = ids.get(key)!;
        const [p] = await sql()<
          {
            status: string;
            amountCents: number;
            failedReason: string | null;
            ref: string | null;
            statement: string | null;
          }[]
        >`select status, amount_cents, failed_reason, provider_transfer_id as ref, statement_number as statement from marketplace_payouts where run_id = ${runId} and tenant_id = ${tenantId}`;
        expect(
          { status: p!.status, amount: p!.amountCents, reason: p!.failedReason, ref: p!.ref },
          `${provider} ${key}`,
        ).toEqual({ status: after.status, amount: after.amount, reason: after.reason, ref: after.ref });
        expect(/^MP-\d{4}-\d{6}$/.test(p!.statement ?? "")).toBe(["released", "paid", "failed"].includes(after.status));
        const movements = await sql()<
          { kind: string; share: number }[]
        >`select kind, share_cents as share from marketplace_entries where tenant_id = ${tenantId} and kind in ('payout', 'adjustment')`;
        expect(
          movements
            .map((m) => [m.kind, m.share])
            .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || Number(a[1]) - Number(b[1])),
          `${provider} ${key} movements`,
        ).toEqual(after.after);
        const [bal] = await sql()<
          { balance: number }[]
        >`select coalesce(sum(share_cents), 0)::int as balance from marketplace_entries where tenant_id = ${tenantId}`;
        expect(bal!.balance, `${provider} ${key} balance`).toBe(after.balance);
      }
    });
  }
});

describe("who schedules the runs once the portal doesn't (ADR 0469)", () => {
  const seed = () => {
    const dir = new URL("../migrations/", import.meta.url);
    const file = readdirSync(dir).find((f) => f.endsWith("_payout_scheduler_console.sql"))!;
    return readFileSync(new URL(file, dir), "utf8");
  };
  const value = async () => {
    const [row] = await sql()<{ value: unknown }[]>`select value from platform_settings where key = 'payoutScheduler'`;
    return row?.value ?? null;
  };

  it("seeds the console where nothing was set, and leaves what was set alone", async () => {
    await sql()`delete from platform_settings where key = 'payoutScheduler'`;
    await sql().unsafe(seed());
    expect(await value()).toBe("console");
    await sql()`update platform_settings set value = '"portal"'::jsonb where key = 'payoutScheduler'`;
    await sql().unsafe(seed());
    expect(await value()).toBe("portal");
    await sql()`delete from platform_settings where key = 'payoutScheduler'`;
  });
});
