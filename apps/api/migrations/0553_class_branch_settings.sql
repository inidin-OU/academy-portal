-- deploy: expand (ADR 0552)

create table class_branch_settings (
  tenant_id uuid not null references tenants (id) on delete cascade,
  class_id uuid not null references classes (id) on delete cascade,
  module_id uuid not null references course_modules (id) on delete cascade,
  enabled boolean not null,
  updated_by uuid references users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (class_id, module_id)
);
create index class_branch_settings_module_idx on class_branch_settings (module_id);
alter table class_branch_settings enable row level security;
create policy tenant_isolation on class_branch_settings
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on class_branch_settings to academy_app;
create function branch_visible(p_way uuid, p_user uuid) returns boolean language sql stable as $$
  select not exists (select 1 from class_branch_settings s where s.module_id = p_way and not s.enabled)
    or exists (
      select 1 from course_modules w join courses c on c.id = w.course_id
      where w.id = p_way and (
        (c.access = 'organisation' and c.price_cents is null and exists (select 1 from users u where u.id = p_user and not u.external))
        or exists (select 1 from course_enrollments e where e.course_id = c.id and e.user_id = p_user and e.status = 'active')
        or exists (select 1 from training_requirements r join team_members m on m.team_id = r.team_id
                   where r.course_id = c.id and r.archived_at is null and m.user_id = p_user)
        or (c.kind = 'course' and program_course_open(c.id, p_user))
        or course_offer_access(c.id, p_user)
        or exists (select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id
                   where a.course_id = c.id and m.user_id = p_user
                     and not exists (select 1 from class_branch_settings s
                                     where s.class_id = a.class_id and s.module_id = p_way and not s.enabled))
      )
    )
$$;
create or replace function course_counted_items(p_course uuid, p_user uuid) returns setof uuid language sql stable as $$
  with ways as (
    select m.id, m.branch_point_id, m.position, l.id as lesson
    from course_modules m
    join course_branch_points b on b.id = m.branch_point_id and b.kind = 'choice'
    cross join lateral (
      select lo.id from learning_objects lo where lo.module_id = m.id and m.linked_course_id is null
      union all
      select x from course_link_lessons(m.id) x where m.linked_course_id is not null
    ) l(id)
    where m.course_id = p_course and branch_visible(m.id, p_user)
  )
  select lo.id from learning_objects lo join course_modules m on m.id = lo.module_id
  where m.course_id = p_course and m.branch_point_id is null
  union all
  select ways.lesson from (
    select w.id, row_number() over (
             partition by w.branch_point_id
             order by (w.done = w.n) desc, w.chosen desc, w.done desc, w.n, w.position, w.id) as rank,
           least(coalesce(b.min_count, 1), count(*) over (partition by w.branch_point_id)) as need
    from (
      select ways.id, ways.branch_point_id, ways.position, count(*) as n,
             count(p.learning_object_id) filter (where p.status = 'completed') as done,
             exists (select 1 from course_branch_choices c where c.module_id = ways.id and c.user_id = p_user) as chosen
      from ways
      left join lo_progress p on p.learning_object_id = ways.lesson and p.user_id = p_user
      group by ways.id, ways.branch_point_id, ways.position
    ) w
    join course_branch_points b on b.id = w.branch_point_id
  ) way
  join ways on ways.id = way.id
  where way.rank <= way.need
$$;
create or replace function linked_lesson_courses(p_lo uuid, p_user uuid)
returns table (course_id uuid, way_id uuid, version_id uuid) language sql stable as $$
  select a.id, w.id, w.linked_version_id
  from course_modules w
  join courses a on a.id = w.course_id and a.status = 'published'
  where w.linked_course_id is not null
    and p_lo in (select course_link_lessons(w.id))
    and course_access(a.id, p_user)
    and course_knowledge_ok(w.linked_course_id, p_user)
    and branch_visible(w.id, p_user)
  order by a.id
$$;
