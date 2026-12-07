
create table hr_connections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null unique references tenants (id) on delete cascade,
  kind text not null check (kind in ('personio')),
  credentials text not null,
  credentials_hint text not null,
  owned_fields text[] not null default '{jobTitle,department,location,employeeNumber,entryDate,managerId}',
  match_by text not null default 'email' check (match_by in ('email', 'employee_number')),
  create_people boolean not null default true,
  deactivate boolean not null default true,
  teams_from text check (teams_from in ('department', 'location')),
  sync_hour smallint not null default 3 check (sync_hour between 0 and 23),
  confirmed_at timestamptz,
  enabled boolean not null default true,
  hook_token_hash text,
  base_url text,
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_run_at timestamptz,
  last_success_at timestamptz
);

create table hr_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  connection_id uuid not null references hr_connections (id) on delete cascade,
  mode text not null check (mode in ('preview', 'apply')),
  trigger text not null check (trigger in ('schedule', 'manual', 'webhook')),
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  counts jsonb not null default '{}',
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index hr_runs_connection_idx on hr_runs (connection_id, started_at desc);
create unique index hr_runs_one_running_idx on hr_runs (connection_id) where status = 'running';

create table hr_run_items (
  id bigserial primary key,
  tenant_id uuid not null references tenants (id) on delete cascade,
  run_id uuid not null references hr_runs (id) on delete cascade,
  external_id text not null,
  email text,
  user_id uuid references users (id) on delete set null,
  action text not null check (action in ('create', 'update', 'deactivate', 'reactivate', 'unchanged', 'skip', 'error')),
  fields text[] not null default '{}',
  message text
);
create index hr_run_items_run_idx on hr_run_items (run_id);
create table hr_person_links (
  tenant_id uuid not null references tenants (id) on delete cascade,
  connection_id uuid not null references hr_connections (id) on delete cascade,
  external_id text not null,
  user_id uuid not null references users (id) on delete cascade,
  missing smallint not null default 0,
  suspended_by_hr boolean not null default false,
  primary key (connection_id, external_id),
  unique (connection_id, user_id)
);

do $$
declare t text;
begin
  foreach t in array array['hr_connections', 'hr_runs', 'hr_run_items', 'hr_person_links'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
grant usage on sequence hr_run_items_id_seq to academy_app;

alter table users drop constraint users_employment_source_check;
alter table users add constraint users_employment_source_check check (employment_source in ('manual', 'scim', 'entra', 'hr'));
alter table teams drop constraint teams_source_check;
alter table teams add constraint teams_source_check check (source in ('manual', 'entra', 'google', 'scim', 'hr'));
