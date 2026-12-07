
create table scim_tokens (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  token_hash    text not null unique,
  prefix        text not null,
  created_by    uuid references users (id) on delete set null,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);
create index scim_tokens_tenant_idx on scim_tokens (tenant_id);
alter table scim_tokens enable row level security;
create policy tenant_isolation on scim_tokens
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on scim_tokens to academy_app;

alter table users
  add column suspended_at timestamptz,
  add column scim_id text;
create unique index users_scim_idx on users (tenant_id, scim_id) where scim_id is not null;
alter table teams drop constraint teams_source_check;
alter table teams add constraint teams_source_check check (source in ('manual', 'entra', 'scim'));
alter table teams drop constraint teams_check;
alter table teams add constraint teams_entra_group check (source <> 'entra' or external_id is not null);
