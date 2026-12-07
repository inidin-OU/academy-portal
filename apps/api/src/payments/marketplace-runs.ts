/**
 * Payout runs (ADR 0205). The admin console prepares them and decides when (ADR 0469): a run
 * takes, per organisation, the entries that are available and not yet paid out; organisations whose
 * seller data is incomplete are withheld. What the portal does is carry out: releasing a run numbers
 * its statements, ties the entries to their payout and books each payout against the balance, a
 * provider's run then pays each payout through its payer, and a failed transfer is booked back, so the
 * next run pays it again.
 */
import type { OrganisationPayoutView, PayoutWithheld } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { issueStamp } from "../time/company.js";

/**
 * Releases a prepared run: statements numbered, entries tied to their payout, each payout booked
 * against the balance. A provider's run then pays each payout through it (`pay`); a payment that
 * fails is booked back, like a failed transfer of the manual way. A provider that could pay only
 * part (Mollie routes from the payments it took) books the rest back for the next run.
 */
export async function releaseRun(
  sql: Sql,
  runId: string,
  by: string | null,
  pay?: (p: {
    payoutId: string;
    tenantId: string;
    amountCents: number;
    currency: string;
    statementNumber: string;
  }) => Promise<string | { ref: string; paidCents: number }>,
): Promise<void> {
  await sql.begin(async (tx) => {
    const [run] = await tx<
      { id: string }[]
    >`select id from marketplace_payout_runs where id = ${runId} and status = 'prepared' for update`;
    if (!run) throw new HttpError(409, "payout_run_not_prepared", "only a prepared run can be released");
    // Organisation erasure locks tenants first. Use a stable order across a run with several sellers.
    await tx`select id from tenants where id in (select tenant_id from marketplace_payouts where run_id = ${runId}
      and status = 'prepared') order by id for key share`;
    // zone: company – the statements' date and the year of their numbers from one instant in the company's zone,
    // kept with the run (its time_zone) for drawing them again
    const stamp = issueStamp();
    const payouts = await tx<
      { id: string; tenantId: string; currency: string }[]
    >`select id, tenant_id, currency from marketplace_payouts where run_id = ${runId} and status = 'prepared'`;
    for (const p of payouts) {
      await tx`update marketplace_entries set payout_id = ${p.id}
        where tenant_id = ${p.tenantId} and payout_id is null and kind <> 'payout' and not settled
          -- The run's cutoff as stored, to the microsecond: read into JavaScript it is cut to the
          -- millisecond, and an entry of that same millisecond would stay out (ADR 0520).
          and available_at <= (select cutoff from marketplace_payout_runs where id = ${runId})`;
      const [sum] = await tx<
        { amount: number }[]
      >`select coalesce(sum(share_cents), 0)::int as amount from marketplace_entries where payout_id = ${p.id}`;
      const amount = Math.max(0, sum!.amount);
      const [seq] = await tx<{ n: string }[]>`select nextval('marketplace_statement_number') as n`;
      await tx`update marketplace_payouts set status = 'released', amount_cents = ${amount}, statement_number = ${`MP-${stamp.year}-${seq!.n.padStart(6, "0")}`} where id = ${p.id}`;
      await tx`insert into marketplace_entries (tenant_id, kind, source_id, share_cents, currency, payout_id)
        values (${p.tenantId}, 'payout', ${`payout:${p.id}`}, ${-amount}, ${p.currency}, ${p.id})`;
    }
    await tx`update marketplace_payout_runs set status = 'released', released_by = ${by}, released_at = ${stamp.at},
      time_zone = ${stamp.zone} where id = ${runId}`;
  });
  if (!pay) return;
  const released = await sql<
    { id: string; tenantId: string; amountCents: number; currency: string; statementNumber: string }[]
  >`
    select id, tenant_id, amount_cents, currency, statement_number from marketplace_payouts where run_id = ${runId} and status = 'released' and amount_cents > 0`;
  for (const p of released) {
    try {
      const out = await pay({
        payoutId: p.id,
        tenantId: p.tenantId,
        amountCents: p.amountCents,
        currency: p.currency,
        statementNumber: p.statementNumber,
      });
      const { ref, paidCents } = typeof out === "string" ? { ref: out, paidCents: p.amountCents } : out;
      const rest = p.amountCents - paidCents;
      await sql.begin(async (tx) => {
        if (rest > 0) await tx`select id from tenants where id = ${p.tenantId} for key share`;
        await tx`update marketplace_payouts set status = 'paid', paid_at = now(), marked_by = ${by}, provider_transfer_id = ${ref}, amount_cents = ${paidCents},
          failed_reason = ${rest > 0 ? `paid ${paidCents} of ${p.amountCents}; the rest follows with the next run` : null} where id = ${p.id}`;
        if (rest > 0)
          await tx`insert into marketplace_entries (tenant_id, kind, source_id, share_cents, currency)
          values (${p.tenantId}, 'adjustment', ${`payout_rest:${p.id}`}, ${rest}, ${p.currency}) on conflict (source_id) do nothing`;
      });
    } catch (err) {
      await markPayout(sql, p.id, false, (err instanceof Error ? err.message : String(err)).slice(0, 300), by);
    }
  }
}

/** Failed payments book an adjustment referencing the organisation after updating the payout. */
async function lockPayoutTenant(tx: Tx, payoutId: string) {
  await tx`select t.id from tenants t join marketplace_payouts p on p.tenant_id = t.id where p.id = ${payoutId}
    for key share of t`;
}

/** A released payout reached the organisation, or its transfer failed (booked back for the next run). */
export async function markPayout(
  sql: Sql,
  payoutId: string,
  paid: boolean,
  reason: string | undefined,
  by: string | null,
): Promise<{ tenantId: string }> {
  return sql.begin(async (tx) => {
    if (!paid) await lockPayoutTenant(tx, payoutId);
    const [p] = await tx<{ tenantId: string; amountCents: number; currency: string }[]>`
      select tenant_id, amount_cents, currency from marketplace_payouts where id = ${payoutId} and status = 'released' for update`;
    if (!p) throw new HttpError(409, "payout_not_released", "only a released payout can be marked paid or failed");
    if (paid) {
      await tx`update marketplace_payouts set status = 'paid', paid_at = now(), marked_by = ${by} where id = ${payoutId}`;
    } else {
      await tx`update marketplace_payouts set status = 'failed', failed_reason = ${reason ?? null}, marked_by = ${by} where id = ${payoutId}`;
      await tx`insert into marketplace_entries (tenant_id, kind, source_id, share_cents, currency)
        values (${p.tenantId}, 'adjustment', ${`payout_failed:${payoutId}`}, ${p.amountCents}, ${p.currency}) on conflict (source_id) do nothing`;
    }
    return { tenantId: p.tenantId };
  });
}

/**
 * A payout the provider reported failed after the run paid it (Mangopay's bank wire is asynchronous):
 * marked failed and booked back, so the next run pays it again.
 */
export async function payoutFailedAtProvider(sql: Sql, payoutId: string, reason: string): Promise<void> {
  await sql.begin(async (tx) => {
    await lockPayoutTenant(tx, payoutId);
    const [p] = await tx<{ tenantId: string; amountCents: number; currency: string }[]>`
      select tenant_id, amount_cents, currency from marketplace_payouts where id = ${payoutId} and status in ('released', 'paid') for update`;
    if (!p) return;
    await tx`update marketplace_payouts set status = 'failed', failed_reason = ${reason}, paid_at = null where id = ${payoutId}`;
    await tx`insert into marketplace_entries (tenant_id, kind, source_id, share_cents, currency)
      values (${p.tenantId}, 'adjustment', ${`payout_failed:${payoutId}`}, ${p.amountCents}, ${p.currency}) on conflict (source_id) do nothing`;
  });
}

export async function organisationPayouts(sql: Sql, tenantId: string): Promise<OrganisationPayoutView[]> {
  const rows = await sql<
    {
      id: string;
      runNumber: string;
      amountCents: number;
      currency: string;
      status: OrganisationPayoutView["status"];
      withheld: PayoutWithheld[];
      statementNumber: string | null;
      createdAt: Date;
      paidAt: Date | null;
    }[]
  >`
    select p.id, r.number as run_number, p.amount_cents, p.currency, p.status, p.withheld, p.statement_number, p.created_at, p.paid_at
    from marketplace_payouts p join marketplace_payout_runs r on r.id = p.run_id
    where p.tenant_id = ${tenantId} and p.status <> 'cancelled' order by p.created_at desc limit 100`;
  return rows.map((r) => ({
    ...r,
    runNumber: Number(r.runNumber),
    createdAt: r.createdAt.toISOString(),
    paidAt: r.paidAt?.toISOString() ?? null,
  }));
}
