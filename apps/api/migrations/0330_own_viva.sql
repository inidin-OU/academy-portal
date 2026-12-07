
create table organisation_viva (
  tenant_id          uuid primary key references tenants (id) on delete cascade,
  live               boolean not null,
  merchant_id        text not null,
  api_key            text not null,
  client_id          text not null,
  client_secret      text not null,
  key_hint           text not null,
  source_code        text,
  checked_at         timestamptz not null default now(),
  webhook_checked_at timestamptz,
  klarna             boolean not null default false,
  updated_by         uuid references users (id) on delete set null,
  updated_at         timestamptz not null default now()
);

alter table organisation_viva enable row level security;
create policy tenant_isolation on organisation_viva
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on organisation_viva to academy_app;
