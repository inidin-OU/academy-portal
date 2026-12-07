/** Archives financial documents before deleting the organisation that owns them. */
import type { Sql, Tx } from "../db/client.js";

/**
 * The accounting archive (ADR 0324; applicable accounting requirements § 12, Art. 17(3)(b) GDPR). Invoices,
 * orders and payment records the platform must keep seven years after their financial year, even
 * when the person's account or the organisation is erased: before the rows go (by cascade with the
 * account or the tenant), a copy of each moves to `accounting_archive`, with the organisation as its
 * invoices name it and the buyer of a platform sale. Locked: the portal only adds to it and never
 * shows it; the admin console shows it to its accounting role alone; the daily sweep deletes each
 * record once its seven years are over (retention/platform.ts).
 */

/** What an organisation's erasure must not lose: the marketplace's records (ADR 0315 refused the erasure for them before). */
export const ORGANISATION_RECORDS = [
  "marketplace_invoices",
  "marketplace_commission_invoices",
  "marketplace_payouts",
  "marketplace_entries",
] as const;

type Db = Sql | Tx;

/**
 * Copies an organisation's accounting records into the archive, in the transaction that deletes the
 * organisation: its marketplace invoices (with the item sold), commission invoices, payouts (with
 * their run) and ledger entries, the orders and course payments those name, the course requests its
 * learners paid the platform for, and the organisation's seller details (legal name, address, VAT and registration numbers; not its bank details). Runs
 * on the owner connection. Returns the count per source.
 */
export async function archiveOrganisationRecords(tx: Db, tenantId: string): Promise<Record<string, number>> {
  const [party] = await tx<{ organisation: Record<string, unknown> }[]>`
    select jsonb_strip_nulls(jsonb_build_object('name', coalesce(s.legal_name, t.name), 'organisation', t.name,
      'addressLine1', s.address_line1, 'addressLine2', s.address_line2, 'postalCode', s.postal_code, 'city', s.city,
      'country', s.country, 'vatNumber', s.vat_number, 'registrationNumber', s.registration_number, 'vatNote', s.vat_note)) as organisation
    from tenants t left join marketplace_sellers s on s.tenant_id = t.id where t.id = ${tenantId}`;
  if (!party) return {};
  const org = tx.json(party.organisation as never);
  const counts: Record<string, number> = {};
  const add = async (source: string, rows: ReturnType<Tx>) => {
    const done = await tx`
      insert into accounting_archive (source, source_id, tenant_id, organisation, record, occurred_at, reason)
      select ${source}::text, x.id::text, ${tenantId}::uuid, ${org}::jsonb, x.record, x.occurred_at, 'organisation_erased' from (${rows}) x
      on conflict (source, source_id) do nothing`;
    if (done.count) counts[source] = done.count;
  };
  await add(
    "marketplace_invoices",
    tx`
    select i.id, to_jsonb(i) || jsonb_build_object('item',
      coalesce(c.title, o.course_title, l.title, p.title, offer.snapshot->>'title' || coalesce(' (' || to_char(x.period_start, 'YYYY-MM-DD') || ' – ' || to_char(x.period_end, 'YYYY-MM-DD') || ')', ''), '')) as record,
      i.issued_at as occurred_at
    from marketplace_invoices i left join orders o on o.id = i.order_id
      left join course_offer_payments x on x.id = coalesce(i.offer_payment_id, i.corrected_payment_id) left join course_offer_purchases op on op.id = x.purchase_id left join course_offers offer on offer.id = op.offer_id
      left join courses c on c.id = o.course_id left join live_sessions l on l.id = o.live_session_id left join mentoring_packages p on p.id = o.mentoring_package_id
    where i.tenant_id = ${tenantId}`,
  );
  await add(
    "marketplace_commission_invoices",
    tx`
    select i.id, to_jsonb(i) || jsonb_build_object('credits', (select coalesce(jsonb_agg(c.number order by c.number), '[]'::jsonb)
        from marketplace_commission_credit_refs r join marketplace_commission_invoices c on c.id = r.invoice_id
        where r.credit_id = i.id)) as record, i.issued_at as occurred_at
    from marketplace_commission_invoices i where i.tenant_id = ${tenantId}`,
  );
  await add(
    "marketplace_payouts",
    tx`
    select p.id, to_jsonb(p) || jsonb_build_object('runNumber', r.number, 'runProvider', r.provider) as record, coalesce(p.paid_at, p.created_at) as occurred_at
    from marketplace_payouts p join marketplace_payout_runs r on r.id = p.run_id where p.tenant_id = ${tenantId}`,
  );
  await add(
    "marketplace_entries",
    tx`
    -- From its payout to the organisation when one was paid, or released at 0 (ADR 0324 addendum), else from the sale.
    select e.id, to_jsonb(e) as record,
      coalesce((select case when p.status = 'paid' then p.paid_at when p.status = 'released' and p.amount_cents = 0 then r.released_at end
        from marketplace_payouts p join marketplace_payout_runs r on r.id = p.run_id where p.id = e.payout_id), e.occurred_at) as occurred_at
    from marketplace_entries e where e.tenant_id = ${tenantId}`,
  );
  await add(
    "orders",
    tx`
    select o.id, to_jsonb(o) as record, coalesce(o.paid_at, o.created_at) as occurred_at from orders o
    where o.tenant_id = ${tenantId} and (exists (select 1 from marketplace_invoices i where i.order_id = o.id)
      or exists (select 1 from marketplace_entries e where e.order_id = o.id))`,
  );
  await add(
    "course_offer_payments",
    tx`
    select x.id, to_jsonb(x) as record, x.paid_at as occurred_at from course_offer_payments x
    where x.tenant_id = ${tenantId} and exists (select 1 from marketplace_invoices i where i.offer_payment_id = x.id)`,
  );
  // The platform's own sales made in the organisation: course requests its learners paid the platform for.
  await add(
    "course_orders",
    tx`
    select o.id, to_jsonb(o) || jsonb_build_object('buyerName', a.name, 'buyerEmail', a.email) as record, o.paid_at as occurred_at
    from course_orders o left join accounts a on a.id = o.account_id
    where o.tenant_id = ${tenantId} and o.pay = 'money' and o.paid_at is not null`,
  );
  return counts;
}

/**
 * Copies an account's own purchases from the platform into the archive before the account is deleted
 * (they go with it by cascade): paid course requests and later purchases of their features, with the buyer's name and email
 * as the account had them. The payments ledger (`platform_payments`) keeps its rows anyway, without the
 * link to the account. Runs on the owner connection, in the erasure's transaction.
 */
export async function archiveAccountRecords(tx: Db, accountId: string): Promise<number> {
  const buyer = tx`jsonb_build_object('buyerName', a.name, 'buyerEmail', a.email)`;
  const orders = await tx`
    insert into accounting_archive (source, source_id, tenant_id, account_id, record, occurred_at, reason)
    select 'course_orders', o.id::text, o.tenant_id, o.account_id, to_jsonb(o) || ${buyer}, o.paid_at, 'account_erased'
    from course_orders o join accounts a on a.id = o.account_id
    where o.account_id = ${accountId} and o.pay = 'money' and o.paid_at is not null
    on conflict (source, source_id) do nothing`;
  const features = await tx`
    insert into accounting_archive (source, source_id, account_id, record, occurred_at, reason)
    select 'course_feature_orders', o.id::text, o.account_id, to_jsonb(o) || ${buyer}, o.paid_at, 'account_erased'
    from course_feature_orders o join accounts a on a.id = o.account_id
    where o.account_id = ${accountId} and o.paid_at is not null
    on conflict (source, source_id) do nothing`;
  return orders.count + features.count;
}
