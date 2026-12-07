
create table platform_mangopay (
  id          boolean primary key default true check (id),
  client_id   text not null,
  api_key     bytea not null,
  key_hint    text not null,
  sandbox     boolean not null,
  hook_email  text,
  hooks       jsonb not null default '{}'::jsonb,
  updated_by  uuid references accounts (id) on delete set null,
  updated_at  timestamptz not null default now()
);
revoke all on platform_mangopay from academy_app;

alter table organisation_payments
  add column mangopay_user_id text unique,
  add column mangopay_wallet_id text,
  add column mangopay_recipient_id text,
  add column mangopay_status jsonb,
  add column mangopay_connected_at timestamptz;
create table mangopay_payers (
  user_id     uuid not null references users (id) on delete cascade,
  currency    text not null,
  payer_id    text not null,
  wallet_id   text not null unique,
  created_at  timestamptz not null default now(),
  primary key (user_id, currency)
);
revoke all on mangopay_payers from academy_app;
alter table orders
  add column mangopay_payin_id text unique,
  add column mangopay_payer_id text,
  add column mangopay_wallet_id text;
create table marketplace_mangopay_moves (
  id           uuid primary key default gen_random_uuid(),
  payout_id    uuid references marketplace_payouts (id) on delete cascade,
  tenant_id    uuid not null references tenants (id) on delete cascade,
  order_id     uuid references orders (id) on delete cascade,
  kind         text not null check (kind in ('transfer', 'payout', 'settlement')),
  mangopay_id  text not null unique,
  debited_cents integer not null check (debited_cents >= 0),
  fees_cents   integer not null default 0 check (fees_cents >= 0),
  share_cents  integer not null,
  status       text not null check (status in ('created', 'succeeded', 'failed')),
  failed_reason text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((kind = 'payout') = (order_id is null)),
  check (kind = 'settlement' or payout_id is not null)
);
create index marketplace_mangopay_moves_order on marketplace_mangopay_moves (order_id);
create index marketplace_mangopay_moves_tenant on marketplace_mangopay_moves (tenant_id, kind);
revoke all on marketplace_mangopay_moves from academy_app;
create table marketplace_mangopay_disputes (
  dispute_id   text primary key,
  order_id     uuid not null references orders (id) on delete cascade,
  repudiation_id text,
  amount_cents integer not null,
  status       text not null,
  result       text,
  settlement_id text,
  updated_at   timestamptz not null default now()
);
create index marketplace_mangopay_disputes_order on marketplace_mangopay_disputes (order_id);
revoke all on marketplace_mangopay_disputes from academy_app;
