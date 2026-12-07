alter table teams drop constraint teams_source_check;
alter table teams add constraint teams_source_check check (source in ('manual', 'entra', 'google', 'scim', 'hr', 'rule'));
alter table teams add column rule_conditions jsonb;
alter table teams add constraint teams_rule_conditions check ((source = 'rule') = (rule_conditions is not null));

create table automation_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  enabled boolean not null default true,
  trigger jsonb not null,
  conditions jsonb not null default '[]',
  actions jsonb not null,
  active_since timestamptz not null default now(),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_run_at timestamptz,
  unique (tenant_id, name),
  unique (tenant_id, id)
);
create table automation_rule_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  rule_id uuid not null,
  subject_key text not null,
  user_id uuid references users(id) on delete cascade,
  outcome text not null check (outcome in ('done', 'skipped', 'failed')),
  details jsonb not null default '[]',
  created_at timestamptz not null default now(),
  unique (rule_id, subject_key),
  foreign key (tenant_id, rule_id) references automation_rules(tenant_id, id) on delete cascade
);
create index automation_rule_runs_recent on automation_rule_runs(rule_id, created_at desc);
create table employment_changes (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  field text not null check (field in ('department', 'location', 'jobTitle', 'managerId')),
  old_value text,
  new_value text,
  changed_at timestamptz not null default now()
);
create index employment_changes_recent on employment_changes(tenant_id, changed_at);
create function record_employment_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.department is distinct from old.department then
    insert into employment_changes (tenant_id, user_id, field, old_value, new_value) values (new.tenant_id, new.id, 'department', old.department, new.department);
  end if;
  if new.location is distinct from old.location then
    insert into employment_changes (tenant_id, user_id, field, old_value, new_value) values (new.tenant_id, new.id, 'location', old.location, new.location);
  end if;
  if new.job_title is distinct from old.job_title then
    insert into employment_changes (tenant_id, user_id, field, old_value, new_value) values (new.tenant_id, new.id, 'jobTitle', old.job_title, new.job_title);
  end if;
  if new.manager_id is distinct from old.manager_id then
    insert into employment_changes (tenant_id, user_id, field, old_value, new_value) values (new.tenant_id, new.id, 'managerId', old.manager_id::text, new.manager_id::text);
  end if;
  return new;
end $$;
create trigger users_employment_change after update of department, location, job_title, manager_id on users
  for each row when (new.erased_at is null) execute function record_employment_change();
create table escalation_settings (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  enabled boolean not null default true,
  lead_days integer not null default 7 check (lead_days between 1 and 90),
  line_days integer not null default 21 check (line_days between 1 and 180),
  check (line_days > lead_days),
  updated_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['automation_rules', 'automation_rule_runs', 'employment_changes', 'escalation_settings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  end loop;
end $$;
grant select, insert, update, delete on automation_rules, automation_rule_runs, employment_changes, escalation_settings to academy_app;
