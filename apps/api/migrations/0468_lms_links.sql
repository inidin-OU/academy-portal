-- deploy: expand
create table lms_links (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  account_id  uuid not null references accounts (id) on delete cascade,
  identity    text not null,
  status      text not null default 'active' check (status in ('active', 'blocked')),
  created_at  timestamptz not null default now(),
  unique (tenant_id, identity)
);
create index lms_links_account_idx on lms_links (account_id);
alter table lms_links enable row level security;
create policy tenant_isolation on lms_links
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on lms_links to academy_app;
