
create table platform_viva (
  id                boolean primary key default true check (id),
  live              boolean not null,
  partner_name      text not null,
  logo_url          text not null,
  merchant_id       text,
  api_key           bytea,
  client_id         text,
  client_secret     bytea,
  source_code       text,
  isv_client_id     text,
  isv_client_secret bytea,
  reseller_id       text,
  reseller_key      bytea,
  isv_webhook_url   text,
  key_hint          text not null,
  updated_by        uuid references accounts (id) on delete set null,
  updated_at        timestamptz not null default now(),
  check ((merchant_id is null) = (api_key is null) and (merchant_id is null) = (client_id is null) and (merchant_id is null) = (client_secret is null) and (merchant_id is null) = (source_code is null)),
  check ((isv_client_id is null) = (isv_client_secret is null) and (isv_client_id is null) = (reseller_id is null) and (isv_client_id is null) = (reseller_key is null)),
  check (merchant_id is not null or isv_client_id is not null)
);
revoke all on platform_viva from academy_app;

alter table organisation_payments
  add column viva_account_id text unique,
  add column viva_account_kind text check (viva_account_kind in ('marketplace', 'isv')),
  add column viva_invitation_url text,
  add column viva_merchant_id text,
  add column viva_source_code text,
  add column viva_status jsonb,
  add column viva_connected_at timestamptz,
  add check ((viva_account_id is null) = (viva_account_kind is null));
alter table orders
  add column viva_order_code text unique,
  add column viva_transaction_id text unique,
  add column viva_merchant_id text,
  add column viva_return_url text,
  add column viva_cancel_url text,
  add column viva_state text;
create table marketplace_viva_refunds (
  transaction_id text primary key,
  order_id       uuid not null references orders (id) on delete cascade,
  amount_cents   integer not null check (amount_cents > 0),
  created_at     timestamptz not null default now()
);
create index marketplace_viva_refunds_order on marketplace_viva_refunds (order_id);
revoke all on marketplace_viva_refunds from academy_app;
create table marketplace_viva_moves (
  payout_id     uuid primary key references marketplace_payouts (id) on delete cascade,
  tenant_id     uuid not null references tenants (id) on delete cascade,
  transfer_id   text not null unique,
  amount_cents  integer not null check (amount_cents > 0),
  created_at    timestamptz not null default now()
);
create index marketplace_viva_moves_tenant on marketplace_viva_moves (tenant_id);
revoke all on marketplace_viva_moves from academy_app;
