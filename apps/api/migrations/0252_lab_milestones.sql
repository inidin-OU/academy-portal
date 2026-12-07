create table lab_project_milestones (
  project_id  uuid not null references lab_projects (id) on delete cascade,
  tenant_id   uuid references tenants (id) on delete cascade,
  key         text not null check (key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  position    int not null,
  title       text not null check (length(title) between 1 and 200),
  goal        text not null default '' check (length(goal) <= 2000),
  tests       jsonb not null default '[]',
  primary key (project_id, key)
);

create table lab_milestone_checks (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid references tenants (id) on delete cascade,
  project_id     uuid not null references lab_projects (id) on delete cascade,
  milestone_key  text not null,
  session_id     uuid references lab_sessions (id) on delete set null,
  passed         boolean not null,
  results        jsonb not null,
  created_at     timestamptz not null default now()
);
create index lab_milestone_checks_project_idx on lab_milestone_checks (project_id, milestone_key, created_at desc);
create table lab_project_checkpoints (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid references tenants (id) on delete cascade,
  project_id     uuid not null references lab_projects (id) on delete cascade,
  milestone_key  text not null,
  check_id       uuid references lab_milestone_checks (id) on delete set null,
  files          jsonb not null,
  state_id       uuid references lab_project_states (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (project_id, milestone_key)
);

do $$
declare t text;
begin
  foreach t in array array['lab_project_milestones', 'lab_milestone_checks', 'lab_project_checkpoints'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
