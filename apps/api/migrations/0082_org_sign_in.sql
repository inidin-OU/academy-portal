
create table sso_connections (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references tenants (id) on delete cascade,
  provider            text not null check (provider in ('microsoft', 'google', 'oidc')),
  name                text not null,
  issuer              text not null,
  client_id           text not null,
  client_secret       text not null,
  secret_hint         text not null,
  secret_expires_at   date,
  expiry_reminded_at  timestamptz,
  auto_join           boolean not null default true,
  default_roles       text[] not null default '{student}'
                      check (default_roles <@ array['org_admin', 'trainer', 'mentor', 'mentee', 'student'] and cardinality(default_roles) > 0),
  enforce             boolean not null default true,
  active              boolean not null default false,
  tested_at           timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index sso_connections_tenant_idx on sso_connections (tenant_id);
create unique index sso_connections_issuer_idx on sso_connections (issuer) where provider <> 'google';

create table sso_domains (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants (id) on delete cascade,
  connection_id  uuid not null references sso_connections (id) on delete cascade,
  domain         text not null check (domain = lower(domain)),
  token          text not null,
  verified_at    timestamptz,
  created_at     timestamptz not null default now(),
  unique (connection_id, domain)
);
create index sso_domains_tenant_idx on sso_domains (tenant_id);
create unique index sso_domains_verified_idx on sso_domains (domain) where verified_at is not null;

do $$
declare t text;
begin
  foreach t in array array['sso_connections', 'sso_domains'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
alter table user_identities drop constraint if exists user_identities_provider_check;
alter table user_identities
  add constraint user_identities_provider_check check (provider in ('google', 'microsoft', 'github', 'sso')),
  add column connection_id uuid references sso_connections (id) on delete cascade,
  add constraint user_identities_sso_connection check ((provider = 'sso') = (connection_id is not null));
drop index user_identities_account_provider_idx;
create unique index user_identities_account_provider_idx on user_identities (account_id, provider) where provider <> 'sso';
drop index user_identities_provider_subject_idx;
create unique index user_identities_provider_subject_idx on user_identities (provider, subject) where provider <> 'sso';
create unique index user_identities_connection_subject_idx on user_identities (connection_id, subject) where provider = 'sso';
create unique index user_identities_account_connection_idx on user_identities (account_id, connection_id) where provider = 'sso';
