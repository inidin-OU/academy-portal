
create table ai_connections (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid references tenants (id) on delete cascade,
  name                  text not null check (length(name) between 1 and 80),
  vendor                text not null check (vendor in ('anthropic', 'openai', 'mistral', 'gemini', 'compatible')),
  api_key               text,
  key_hint              text,
  endpoint              text,
  account_name          text,
  monthly_budget_eur    numeric(10, 2) check (monthly_budget_eur is null or monthly_budget_eur >= 0),
  checked_at            timestamptz,
  check_error           text,
  updated_by            uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create unique index ai_connections_name_idx on ai_connections (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create index ai_connections_tenant_idx on ai_connections (tenant_id);

create table ai_models (
  id             uuid primary key default gen_random_uuid(),
  connection_id  uuid not null references ai_connections (id) on delete cascade,
  tenant_id      uuid references tenants (id) on delete cascade,
  kind           text not null check (kind in ('chat', 'embeddings')),
  model          text not null check (length(model) between 1 and 200),
  size           text check (size in ('large', 'medium', 'small')),
  input_price    numeric(10, 4) check (input_price is null or input_price >= 0),
  output_price   numeric(10, 4) check (output_price is null or output_price >= 0),
  created_at     timestamptz not null default now(),
  unique (connection_id, kind, model)
);
create index ai_models_tenant_idx on ai_models (tenant_id);

create table ai_routes (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid references tenants (id) on delete cascade,
  purpose    text not null check (purpose ~ '^[a-z][a-z_.]{1,60}$'),
  position   smallint not null check (position between 0 and 9),
  model_id   uuid not null references ai_models (id) on delete cascade
);
create unique index ai_routes_slot_idx on ai_routes (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), purpose, position);
create index ai_routes_model_idx on ai_routes (model_id);
create table ai_scope_settings (
  tenant_id   uuid references tenants (id) on delete cascade,
  mode        text not null default 'single' check (mode in ('single', 'multi')),
  enabled     boolean not null default true,
  updated_by  uuid,
  updated_at  timestamptz not null default now()
);
create unique index ai_scope_settings_scope_idx on ai_scope_settings (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid));

do $$
declare t text;
begin
  foreach t in array array['ai_connections', 'ai_models', 'ai_routes', 'ai_scope_settings'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
alter table ai_usage
  add column purpose text,
  add column connection_id uuid references ai_connections (id) on delete set null,
  add column model_id uuid references ai_models (id) on delete set null,
  add column cost_eur numeric(12, 6);
create index ai_usage_connection_month_idx on ai_usage (connection_id, created_at) where connection_id is not null;
insert into ai_connections (tenant_id, name, vendor, api_key, key_hint, endpoint, account_name, updated_by, created_at, updated_at)
select i.tenant_id,
  case coalesce(i.vendor, 'compatible')
    when 'anthropic' then 'Anthropic' when 'openai' then 'OpenAI' when 'mistral' then 'Mistral AI' when 'gemini' then 'Google Gemini'
    else coalesce(substring(i.endpoint from '^https?://([^/:]+)'), 'Own server') end,
  coalesce(i.vendor, 'compatible'), nullif(i.api_key, ''), nullif(i.key_hint, ''), i.endpoint, i.account_name, i.updated_by, i.updated_at, i.updated_at
from integration_settings i where i.provider = 'llm';

insert into ai_models (connection_id, tenant_id, kind, model)
select c.id, c.tenant_id, 'chat', coalesce(i.model, case c.vendor
    when 'anthropic' then 'claude-opus-5-5' when 'openai' then 'gpt-5' when 'mistral' then 'mistral-large-latest' when 'gemini' then 'gemini-2.5-pro' end)
from ai_connections c join integration_settings i on i.tenant_id = c.tenant_id and i.provider = 'llm'
where coalesce(i.model, case c.vendor when 'compatible' then null else '' end) is not null;
insert into ai_connections (tenant_id, name, vendor, api_key, key_hint, endpoint, account_name, updated_by, created_at, updated_at)
select i.tenant_id,
  case
    when i.endpoint is null or i.endpoint ~* '^https://api\.openai\.com' then 'OpenAI (embeddings)'
    when i.endpoint ~* '^https://api\.mistral\.ai' then 'Mistral AI (embeddings)'
    else coalesce(substring(i.endpoint from '^https?://([^/:]+)'), 'Own server') || ' (embeddings)' end,
  case
    when i.endpoint is null or i.endpoint ~* '^https://api\.openai\.com' then 'openai'
    when i.endpoint ~* '^https://api\.mistral\.ai' then 'mistral'
    else 'compatible' end,
  nullif(i.api_key, ''), nullif(i.key_hint, ''),
  i.endpoint, i.account_name, i.updated_by, i.updated_at, i.updated_at
from integration_settings i where i.provider = 'embeddings';

insert into ai_models (connection_id, tenant_id, kind, model)
select c.id, c.tenant_id, 'embeddings', coalesce(i.model, 'text-embedding-3-small')
from ai_connections c join integration_settings i on i.tenant_id = c.tenant_id and i.provider = 'embeddings'
where c.name like '% (embeddings)';

insert into ai_routes (tenant_id, purpose, position, model_id)
select m.tenant_id, case m.kind when 'chat' then 'chat.default' else 'embeddings' end, 0, m.id from ai_models m;

insert into ai_scope_settings (tenant_id, mode, updated_at)
select distinct tenant_id, 'single', now() from ai_connections;

delete from integration_settings where provider in ('llm', 'embeddings');
insert into ai_connections (tenant_id, name, vendor, api_key, key_hint, endpoint, updated_by, created_at, updated_at)
select null,
  case p.vendor
    when 'anthropic' then 'Anthropic' when 'openai' then 'OpenAI' when 'mistral' then 'Mistral AI' when 'gemini' then 'Google Gemini'
    else coalesce(substring(p.endpoint from '^https?://([^/:]+)'), 'Own server') end,
  p.vendor, case when p.api_key is null then null else encode(p.api_key, 'base64') end, p.key_hint, p.endpoint, p.updated_by, p.updated_at, p.updated_at
from platform_ai p where p.vendor is not null;

insert into ai_models (connection_id, tenant_id, kind, model)
select c.id, null, 'chat', coalesce(p.model, case c.vendor
    when 'anthropic' then 'claude-opus-5-5' when 'openai' then 'gpt-5' when 'mistral' then 'mistral-large-latest' when 'gemini' then 'gemini-2.5-pro' end)
from ai_connections c cross join platform_ai p
where c.tenant_id is null and coalesce(p.model, case c.vendor when 'compatible' then null else '' end) is not null;

insert into ai_routes (tenant_id, purpose, position, model_id)
select null, 'chat.default', 0, m.id from ai_models m where m.tenant_id is null;

insert into ai_scope_settings (tenant_id, mode, enabled, updated_by, updated_at)
select null, 'single', coalesce((select enabled from platform_ai), false), (select updated_by from platform_ai), now();

drop table platform_ai;
