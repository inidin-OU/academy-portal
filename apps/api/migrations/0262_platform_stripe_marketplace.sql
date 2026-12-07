create table platform_stripe (
  id              boolean primary key default true check (id),
  secret_key      bytea not null,
  webhook_secret  bytea not null,
  key_hint        text not null,
  account_id      text,
  account_name    text,
  livemode        boolean not null,
  automatic_tax   boolean not null default false,
  invoices        boolean not null default false,
  updated_by      uuid references accounts (id) on delete set null,
  updated_at      timestamptz not null default now()
);
create table platform_marketplace (
  id                   boolean primary key default true check (id),
  enabled              boolean not null default false,
  allow_own            boolean not null default true,
  allow_marketplace    boolean not null default true,
  enabled_by           uuid references accounts (id) on delete set null,
  enabled_at           timestamptz,
  updated_by           uuid references accounts (id) on delete set null,
  updated_at           timestamptz not null default now()
);
insert into platform_marketplace (id) values (true);
create table organisation_payments (
  tenant_id          uuid primary key references tenants (id) on delete cascade,
  allow_own          boolean,
  allow_marketplace  boolean,
  exception_note     text check (char_length(exception_note) <= 500),
  exception_by       uuid references accounts (id) on delete set null,
  exception_at       timestamptz,
  route              text check (route in ('own', 'marketplace')),
  route_by           uuid references users (id) on delete set null,
  route_at           timestamptz
);
revoke all on platform_stripe, platform_marketplace, organisation_payments from academy_app;
alter table orders add column stripe_account text not null default 'organisation' check (stripe_account in ('organisation', 'platform'));
update orders o set stripe_account = 'platform'
  where o.checkout_session_id is not null and not exists (select 1 from payment_settings p where p.tenant_id = o.tenant_id);
