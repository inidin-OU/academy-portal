
create function app_user_id() returns uuid language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create function app_system() returns boolean language sql stable as $$
  select coalesce(current_setting('app.system', true), '') = 'on'
$$;

create table mentoring_workspaces (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  mentor_id    uuid not null references users (id) on delete cascade,
  mentee_id    uuid not null references users (id) on delete cascade,
  title        text not null default '' check (length(title) <= 200),
  goal         jsonb,
  status       text not null default 'active' check (status in ('active', 'archived')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  archived_at  timestamptz,
  check (mentor_id <> mentee_id)
);
create unique index mentoring_workspaces_pair_idx on mentoring_workspaces (tenant_id, mentor_id, mentee_id) where status = 'active';
create index mentoring_workspaces_mentor_idx on mentoring_workspaces (mentor_id);
create index mentoring_workspaces_mentee_idx on mentoring_workspaces (mentee_id);

alter table mentoring_workspaces enable row level security;
create policy tenant_isolation on mentoring_workspaces
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy mentoring_member on mentoring_workspaces as restrictive
  using (app_system() or app_user_id() in (mentor_id, mentee_id))
  with check (app_system() or app_user_id() in (mentor_id, mentee_id));
grant select, insert, update, delete on mentoring_workspaces to academy_app;
create function mentoring_can_see(p_workspace uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select app_system() or exists (
    select 1 from mentoring_workspaces w
    where w.id = p_workspace
      and w.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
      and app_user_id() in (w.mentor_id, w.mentee_id)
  )
$$;
alter table bookings add column workspace_id uuid references mentoring_workspaces (id) on delete cascade;

insert into mentoring_workspaces (tenant_id, mentor_id, mentee_id, created_at)
select tenant_id, mentor_id, learner_id, min(created_at)
from bookings
group by tenant_id, mentor_id, learner_id;

update bookings b set workspace_id = w.id
from mentoring_workspaces w
where w.tenant_id = b.tenant_id and w.mentor_id = b.mentor_id and w.mentee_id = b.learner_id;

alter table bookings alter column workspace_id set not null;
create index bookings_workspace_idx on bookings (workspace_id);
create policy mentoring_member on bookings as restrictive
  using (mentoring_can_see(workspace_id))
  with check (mentoring_can_see(workspace_id));
create function mentor_slot_taken(p_slot uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from bookings b where b.slot_id = p_slot and b.status <> 'cancelled')
$$;
