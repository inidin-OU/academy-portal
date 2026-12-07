
alter table users
  add column password_hash text,
  add column password_changed_at timestamptz,
  add column locale text check (locale in ('en', 'de', 'fr', 'es', 'it')),
  add column last_sign_in_at timestamptz;
create table auth_tokens (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  purpose     text not null check (purpose in ('magic', 'reset', 'invite')),
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index auth_tokens_user_idx on auth_tokens (user_id, purpose);
create table user_identities (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  provider    text not null check (provider in ('google', 'microsoft', 'github')),
  subject     text not null,
  email       text,
  created_at  timestamptz not null default now(),
  unique (tenant_id, provider, subject),
  unique (user_id, provider)
);
create index user_identities_subject_idx on user_identities (provider, subject);

do $$
declare t text;
begin
  foreach t in array array['auth_tokens', 'user_identities'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
