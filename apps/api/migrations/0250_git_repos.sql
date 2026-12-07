create table git_repos (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid references tenants (id) on delete cascade,
  owner_id     uuid references users (id) on delete cascade,
  account_id   uuid references accounts (id) on delete cascade,
  owner_key    text not null check (owner_key ~ '^[ua]-[0-9a-f]{12}$'),
  name         text not null check (name ~ '^[a-z0-9][a-z0-9._-]{0,62}$' and name !~ '\.git$'),
  description  text not null default '' check (length(description) <= 300),
  size_bytes   bigint not null default 0,
  created_at   timestamptz not null default now(),
  pushed_at    timestamptz,
  constraint git_repos_owner check (
    (owner_id is not null and tenant_id is not null and account_id is null)
    or (owner_id is null and tenant_id is null and account_id is not null))
);
create unique index git_repos_name_idx on git_repos (owner_key, name);
create index git_repos_owner_idx on git_repos (owner_id) where owner_id is not null;
create index git_repos_account_idx on git_repos (account_id) where account_id is not null;

alter table git_repos enable row level security;
create policy tenant_isolation on git_repos
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on git_repos to academy_app;
alter table access_tokens add column scope text not null default 'api' check (scope in ('api', 'git'));
alter table account_access_tokens add column scope text not null default 'api' check (scope in ('api', 'git'));
