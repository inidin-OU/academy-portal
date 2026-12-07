
create table knowledge_providers (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid references tenants (id) on delete cascade,
  name          text not null check (length(name) between 2 and 120),
  protocol      text not null check (protocol in ('rest', 'mcp')),
  endpoint      text not null check (endpoint ~ '^https://'),
  auth_header   text,
  secret        text,
  config        jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  rights        text not null,
  duties        text[] not null default '{}',
  cautions      text,
  terms_url     text,
  contract      text,
  trust         text not null default 'expert' check (trust in ('official', 'expert', 'general', 'low')),
  languages     text[] not null default '{}',
  enabled       boolean not null default false,
  cost_per_call numeric(10, 4) not null default 0 check (cost_per_call >= 0),
  monthly_eur   numeric(10, 2) check (monthly_eur is null or monthly_eur >= 0),
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index knowledge_providers_tenant on knowledge_providers (tenant_id);
create table knowledge_provider_calls (
  provider_id uuid not null references knowledge_providers (id) on delete cascade,
  tenant_id   uuid references tenants (id) on delete cascade,
  at          timestamptz not null default now(),
  cost_eur    numeric(10, 4) not null default 0,
  hits        int not null default 0
);
create index knowledge_provider_calls_month on knowledge_provider_calls (provider_id, at);
alter table knowledge_providers enable row level security;
create policy tenant_isolation on knowledge_providers
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on knowledge_providers to academy_app;

alter table knowledge_provider_calls enable row level security;
create policy tenant_isolation on knowledge_provider_calls
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert on knowledge_provider_calls to academy_app;
