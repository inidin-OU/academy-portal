
create table integration_settings (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants (id) on delete cascade,
  provider        text not null check (provider in ('heygen', 'synthesia', 'liveavatar')),
  api_key         text not null,
  key_hint        text not null,
  account_name    text,
  webhook_id      text,
  webhook_secret  text,
  updated_by      uuid references users (id) on delete set null,
  updated_at      timestamptz not null default now(),
  unique (tenant_id, provider)
);
alter table integration_settings enable row level security;
create policy tenant_isolation on integration_settings
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on integration_settings to academy_app;

create table avatar_jobs (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  provider         text not null check (provider in ('heygen', 'synthesia')),
  kind             text not null check (kind in ('video', 'template', 'agent', 'translation', 'dubbing')),
  title            text not null,
  request          jsonb not null,
  status           text not null default 'queued' check (status in ('queued', 'running', 'importing', 'done', 'failed')),
  external_ids     text[] not null default '{}',
  state            jsonb not null default '{}',
  error            text,
  video_asset_ids  uuid[] not null default '{}',
  attempts         int not null default 0,
  polls            int not null default 0,
  run_after        timestamptz not null default now(),
  locked_until     timestamptz,
  created_by       uuid references users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index avatar_jobs_due_idx on avatar_jobs (run_after) where status in ('queued', 'running', 'importing');
create index avatar_jobs_tenant_idx on avatar_jobs (tenant_id, created_at desc);
create index avatar_jobs_external_idx on avatar_jobs using gin (external_ids);
alter table avatar_jobs enable row level security;
create policy tenant_isolation on avatar_jobs
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on avatar_jobs to academy_app;
alter table video_assets add column ai_provider text;
