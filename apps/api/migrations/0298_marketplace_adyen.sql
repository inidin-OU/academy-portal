
create table platform_adyen (
  id                boolean primary key default true check (id),
  live              boolean not null,
  live_prefix       text,
  merchant_account  text not null,
  balance_platform  text not null,
  liable_balance_account text not null,
  checkout_key      bytea not null,
  platform_key      bytea not null,
  lem_key           bytea not null,
  hmac_key          bytea,
  platform_hmac_key bytea,
  key_hint          text not null,
  updated_by        uuid references accounts (id) on delete set null,
  updated_at        timestamptz not null default now(),
  check (live = (live_prefix is not null))
);
revoke all on platform_adyen from academy_app;

alter table organisation_payments
  add column adyen_legal_entity_id text unique,
  add column adyen_account_holder_id text unique,
  add column adyen_balance_account_id text,
  add column adyen_status jsonb,
  add column adyen_connected_at timestamptz;
alter table orders
  add column adyen_payment_link_id text unique,
  add column adyen_psp_reference text unique;
create table marketplace_adyen_refunds (
  psp_reference text primary key,
  order_id      uuid not null references orders (id) on delete cascade,
  amount_cents  integer not null check (amount_cents > 0),
  failed        boolean not null default false,
  created_at    timestamptz not null default now()
);
create index marketplace_adyen_refunds_order on marketplace_adyen_refunds (order_id);
revoke all on marketplace_adyen_refunds from academy_app;
create table marketplace_adyen_moves (
  id            uuid primary key default gen_random_uuid(),
  payout_id     uuid not null references marketplace_payouts (id) on delete cascade,
  tenant_id     uuid not null references tenants (id) on delete cascade,
  kind          text not null check (kind in ('internal', 'bank')),
  transfer_id   text not null unique,
  amount_cents  integer not null check (amount_cents > 0),
  status        text not null check (status in ('created', 'succeeded', 'failed')),
  failed_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index marketplace_adyen_moves_tenant on marketplace_adyen_moves (tenant_id, kind);
revoke all on marketplace_adyen_moves from academy_app;
