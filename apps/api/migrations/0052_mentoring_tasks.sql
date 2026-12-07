
create table mentoring_milestones (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  workspace_id  uuid not null references mentoring_workspaces (id) on delete cascade,
  title         text not null check (length(title) between 1 and 200),
  description   text not null default '' check (length(description) <= 2000),
  due_on        date,
  position      int not null default 0,
  completed_at  timestamptz,
  created_by    uuid references users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index mentoring_milestones_workspace_idx on mentoring_milestones (workspace_id, position);

create table mentoring_tasks (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  workspace_id  uuid not null references mentoring_workspaces (id) on delete cascade,
  milestone_id  uuid references mentoring_milestones (id) on delete set null,
  title         text not null check (length(title) between 1 and 200),
  notes         text not null default '' check (length(notes) <= 2000),
  assignee_id   uuid not null references users (id) on delete cascade,
  due_on        date,
  done_at       timestamptz,
  done_by       uuid references users (id) on delete set null,
  created_by    uuid references users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index mentoring_tasks_workspace_idx on mentoring_tasks (workspace_id, created_at);
create index mentoring_tasks_milestone_idx on mentoring_tasks (milestone_id);

do $$
declare t text;
begin
  foreach t in array array['mentoring_milestones', 'mentoring_tasks'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format(
      'create policy mentoring_member on %I as restrictive
         using (mentoring_can_see(workspace_id))
         with check (mentoring_can_see(workspace_id))',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create function mentoring_milestone_progress(p_milestone uuid) returns int language sql stable as $$
  select case
    when m.completed_at is not null then 100
    else coalesce((
      select round(100.0 * count(*) filter (where t.done_at is not null) / nullif(count(*), 0))::int
      from mentoring_tasks t where t.milestone_id = m.id
    ), 0)
  end
  from mentoring_milestones m where m.id = p_milestone
$$;
