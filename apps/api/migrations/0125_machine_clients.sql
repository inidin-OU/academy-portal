create table machine_clients (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null, secret_hash text not null, scopes text[] not null,
  created_at timestamptz not null default now(), revoked_at timestamptz, last_used_at timestamptz
);
create table machine_tokens (
  token_hash text primary key, client_id uuid not null references machine_clients(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  scopes text[] not null, expires_at timestamptz not null
);
create index machine_tokens_expiry on machine_tokens(expires_at);
do $$ declare t text; begin
  foreach t in array array['machine_clients','machine_tokens'] loop
    execute format('alter table %I enable row level security',t);
    execute format('create policy tenant_isolation on %I using (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid) with check (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',t);
    execute format('grant select,insert,update,delete on %I to academy_app',t);
  end loop;
end $$;
