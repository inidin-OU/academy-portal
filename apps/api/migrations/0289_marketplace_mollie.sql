
create table platform_mollie (
  id              boolean primary key default true check (id),
  api_key         bytea not null,
  client_id       text,
  client_secret   bytea,
  key_hint        text not null,
  organization_id text,
  organization_name text,
  testmode        boolean not null,
  updated_by      uuid references accounts (id) on delete set null,
  updated_at      timestamptz not null default now(),
  check ((client_id is null) = (client_secret is null))
);
revoke all on platform_mollie from academy_app;

alter table organisation_payments
  add column mollie_organization text unique,
  add column mollie_refresh_token bytea,
  add column mollie_profile_id text,
  add column mollie_status jsonb,
  add column mollie_connected_at timestamptz;
alter table orders
  add column mollie_payment_id text unique,
  add column mollie_organization text;
create table marketplace_mollie_routes (
  id          uuid primary key default gen_random_uuid(),
  payout_id   uuid not null references marketplace_payouts (id) on delete cascade,
  order_id    uuid not null references orders (id) on delete cascade,
  route_id    text not null unique,
  amount_cents integer not null check (amount_cents > 0),
  created_at  timestamptz not null default now()
);
create index marketplace_mollie_routes_order on marketplace_mollie_routes (order_id);
revoke all on marketplace_mollie_routes from academy_app;
