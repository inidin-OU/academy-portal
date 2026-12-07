
create table mentoring_course_assignments (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  workspace_id  uuid not null references mentoring_workspaces (id) on delete cascade,
  course_id     uuid not null references courses (id) on delete cascade,
  assignee_id   uuid not null references users (id) on delete cascade,
  milestone_id  uuid references mentoring_milestones (id) on delete set null,
  due_on        date,
  status        text not null default 'assigned' check (status in ('assigned', 'suggested')),
  created_by    uuid references users (id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (workspace_id, course_id, assignee_id)
);
create index mentoring_course_assignments_milestone_idx on mentoring_course_assignments (milestone_id);

alter table mentoring_course_assignments enable row level security;
create policy tenant_isolation on mentoring_course_assignments
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy mentoring_member on mentoring_course_assignments as restrictive
  using (mentoring_can_see(workspace_id))
  with check (mentoring_can_see(workspace_id));
grant select, insert, update, delete on mentoring_course_assignments to academy_app;
create function mentoring_course_progress(p_course uuid, p_user uuid) returns int language sql stable as $$
  select coalesce(round(100.0 * count(p.learning_object_id) filter (where p.status = 'completed') / nullif(count(lo.id), 0))::int, 0)
  from course_modules m
  join learning_objects lo on lo.module_id = m.id
  left join lo_progress p on p.learning_object_id = lo.id and p.user_id = p_user
  where m.course_id = p_course
$$;
create or replace function mentoring_milestone_progress(p_milestone uuid) returns int language sql stable as $$
  select case
    when m.completed_at is not null then 100
    else coalesce((
      select round(avg(x.v))::int from (
        select case when t.done_at is not null then 100 else 0 end as v from mentoring_tasks t where t.milestone_id = m.id
        union all
        select mentoring_course_progress(a.course_id, a.assignee_id) from mentoring_course_assignments a
        where a.milestone_id = m.id and a.status = 'assigned'
      ) x
    ), 0)
  end
  from mentoring_milestones m where m.id = p_milestone
$$;
