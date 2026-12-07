
create table organisation_adyen (
  tenant_id          uuid primary key references tenants (id) on delete cascade,
  live               boolean not null,
  live_prefix        text check (live_prefix ~ '^[A-Za-z0-9-]{3,80}$'),
  merchant_account   text not null,
  api_key            text not null,
  hmac_key           text not null,
  key_hint           text not null,
  checked_at         timestamptz not null default now(),
  webhook_checked_at timestamptz,
  klarna             boolean not null default false,
  updated_by         uuid references users (id) on delete set null,
  updated_at         timestamptz not null default now(),
  check (live = (live_prefix is not null))
);

alter table organisation_adyen enable row level security;
create policy tenant_isolation on organisation_adyen
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on organisation_adyen to academy_app;
