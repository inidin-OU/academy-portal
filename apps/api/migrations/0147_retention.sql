create table retention_settings (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  config jsonb not null,
  revision integer not null default 0,
  last_run_at timestamptz
);
create table retention_previews (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  actor_id uuid not null references users(id) on delete cascade,
  revision integer not null,
  config jsonb not null,
  expires_at timestamptz not null default now() + interval '15 minutes'
);
create table retention_holds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  category text check(category in ('records','attemptContents','recordings','chat','externalEvidence','usageLogs')),
  reason text not null,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  released_at timestamptz,
  released_by uuid references users(id) on delete set null
);
create index retention_holds_active on retention_holds(tenant_id, category) where released_at is null;
create table retention_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  started_at timestamptz not null default now(),
  counts jsonb not null
);
create table retention_file_cleanup (
  object_key text primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  category text not null check(category in ('recordings','externalEvidence')),
  attempts integer not null default 0,
  retry_at timestamptz not null default now()
);
alter table quiz_attempts add column content_purged_at timestamptz;
alter table quiz_sessions add column content_purged_at timestamptz;

do $$ declare t text; begin
  foreach t in array array['retention_settings','retention_previews','retention_holds','retention_runs','retention_file_cleanup'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
grant update (answers, content_purged_at) on quiz_attempts to academy_app;
alter table external_training_events drop constraint external_training_events_record_id_fkey;
alter table external_training_events add constraint external_training_events_record_id_fkey
  foreign key (record_id) references training_records(id) on delete set null;
