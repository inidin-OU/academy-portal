
alter table orders
  add column sale_model text check (sale_model in ('agency', 'resale')),
  add column payment_provider text check (payment_provider in ('stripe', 'mollie', 'mangopay', 'adyen', 'viva', 'manual')),
  add column commission_bps integer check (commission_bps between 0 and 10000),
  add column commission_fixed_cents integer check (commission_fixed_cents >= 0),
  add column commission_cents integer,
  add column share_cents integer;
create table marketplace_entries (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references tenants (id) on delete cascade,
  order_id          uuid references orders (id) on delete set null,
  kind              text not null check (kind in ('opening', 'sale', 'refund', 'dispute', 'dispute_won', 'adjustment', 'payout')),
  source_id         text not null unique,
  gross_cents       integer not null default 0,
  tax_cents         integer not null default 0,
  net_cents         integer not null default 0,
  commission_cents  integer not null default 0,
  share_cents       integer not null,
  currency          text not null,
  available_at      timestamptz not null default now(),
  occurred_at       timestamptz not null default now(),
  created_at        timestamptz not null default now()
);
create index marketplace_entries_tenant on marketplace_entries (tenant_id, occurred_at desc);
create index marketplace_entries_order on marketplace_entries (order_id);
revoke all on marketplace_entries from academy_app;
alter table platform_payments
  add column sale_model text check (sale_model in ('agency', 'resale')),
  add column commission_cents integer,
  add column share_cents integer;
update orders set sale_model = 'resale', payment_provider = 'stripe', commission_bps = 0, commission_fixed_cents = 0,
    commission_cents = 0, share_cents = amount_cents - coalesce(tax_cents, 0)
  where stripe_account = 'platform' and status = 'paid';
insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, tax_cents, net_cents, commission_cents, share_cents, currency, available_at, occurred_at)
  select tenant_id, id, 'opening', 'opening:' || id, amount_cents, coalesce(tax_cents, 0), amount_cents - coalesce(tax_cents, 0), 0,
         amount_cents - coalesce(tax_cents, 0), currency, coalesce(paid_at, created_at), coalesce(paid_at, created_at)
  from orders where stripe_account = 'platform' and status = 'paid';
update platform_payments p set sale_model = o.sale_model, commission_cents = o.commission_cents, share_cents = o.share_cents
  from orders o where p.kind = 'organisation_sale' and o.checkout_session_id = p.stripe_id and o.stripe_account = 'platform' and o.status = 'paid';
