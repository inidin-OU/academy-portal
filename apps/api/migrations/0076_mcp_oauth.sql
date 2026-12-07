create table oauth_clients (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(name) between 1 and 120),
  redirect_uris  text[] not null check (cardinality(redirect_uris) between 1 and 10),
  created_at     timestamptz not null default now()
);
grant select, insert on oauth_clients to academy_app;
create table oauth_codes (
  code_hash       text primary key,
  tenant_id       uuid not null references tenants (id) on delete cascade,
  user_id         uuid not null references users (id) on delete cascade,
  client_id       uuid not null references oauth_clients (id) on delete cascade,
  redirect_uri    text not null,
  code_challenge  text not null,
  expires_at      timestamptz not null,
  used_at         timestamptz,
  created_at      timestamptz not null default now()
);
alter table oauth_codes enable row level security;
create policy tenant_isolation on oauth_codes
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on oauth_codes to academy_app;
create table oauth_refresh_tokens (
  id           uuid primary key default gen_random_uuid(),
  token_hash   text not null unique,
  tenant_id    uuid not null references tenants (id) on delete cascade,
  user_id      uuid not null references users (id) on delete cascade,
  client_id    uuid not null references oauth_clients (id) on delete cascade,
  expires_at   timestamptz not null,
  replaced_at  timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index oauth_refresh_tokens_user_idx on oauth_refresh_tokens (user_id, client_id);
alter table oauth_refresh_tokens enable row level security;
create policy tenant_isolation on oauth_refresh_tokens
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on oauth_refresh_tokens to academy_app;
alter table access_tokens add column client_id uuid references oauth_clients (id) on delete cascade;
create index access_tokens_client_idx on access_tokens (user_id, client_id) where client_id is not null;
