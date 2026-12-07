-- deploy: expand (ADR 0552)

create table course_branch_points (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  course_id uuid not null references courses (id) on delete cascade,
  kind text not null check (kind in ('deepening', 'choice')),
  anchor_module_id uuid not null references course_modules (id) on delete cascade,
  anchor_learning_object_id uuid references learning_objects (id) on delete set null,
  title text not null default '' check (length(title) <= 200),
  min_count integer check (min_count >= 1),
  position integer not null,
  created_at timestamptz not null default now(),
  unique (course_id, position),
  check (kind = 'choice' or min_count is null)
);
create index course_branch_points_anchor_idx on course_branch_points (anchor_module_id);
alter table course_modules
  add column branch_point_id uuid references course_branch_points (id) on delete cascade,
  add column teaser text not null default '' check (length(teaser) <= 500),
  add column recommended boolean not null default false;
create index course_modules_branch_point_idx on course_modules (branch_point_id) where branch_point_id is not null;
create table course_branch_choices (
  tenant_id uuid not null references tenants (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  module_id uuid not null references course_modules (id) on delete cascade,
  chosen_at timestamptz not null default now(),
  primary key (user_id, module_id)
);
create index course_branch_choices_module_idx on course_branch_choices (module_id);

do $$
declare t text;
begin
  foreach t in array array['course_branch_points', 'course_branch_choices'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create function course_counted_items(p_course uuid, p_user uuid) returns setof uuid language sql stable as $$
  select lo.id from learning_objects lo join course_modules m on m.id = lo.module_id
  where m.course_id = p_course and m.branch_point_id is null
  union all
  select lo.id from (
    select w.id, row_number() over (
             partition by w.branch_point_id
             order by (w.done = w.n) desc, w.chosen desc, w.done desc, w.n, w.position, w.id) as rank,
           least(coalesce(b.min_count, 1), count(*) over (partition by w.branch_point_id)) as need
    from (
      select m.id, m.branch_point_id, m.position, count(*) as n,
             count(p.learning_object_id) filter (where p.status = 'completed') as done,
             exists (select 1 from course_branch_choices c where c.module_id = m.id and c.user_id = p_user) as chosen
      from course_modules m
      join learning_objects lo on lo.module_id = m.id
      left join lo_progress p on p.learning_object_id = lo.id and p.user_id = p_user
      where m.course_id = p_course and m.branch_point_id is not null
      group by m.id, m.branch_point_id, m.position
    ) w
    join course_branch_points b on b.id = w.branch_point_id and b.kind = 'choice'
  ) way
  join learning_objects lo on lo.module_id = way.id
  where way.rank <= way.need
$$;
create function course_counted_progress(p_course uuid, p_user uuid, out total int, out done int) language sql stable as $$
  select count(*)::int, (count(p.learning_object_id) filter (where p.status = 'completed'))::int
  from course_counted_items(p_course, p_user) i(id)
  left join lo_progress p on p.learning_object_id = i.id and p.user_id = p_user
$$;
create or replace function course_completed_at(p_course uuid, p_user uuid) returns timestamptz language sql stable as $$
  select case when count(*) > 0 and count(*) = count(p.learning_object_id) filter (where p.status = 'completed')
    then max(p.completed_at) end
  from course_counted_items(p_course, p_user) i(id)
  left join lo_progress p on p.learning_object_id = i.id and p.user_id = p_user
$$;
create or replace function mentoring_course_progress(p_course uuid, p_user uuid) returns int language sql stable as $$
  select coalesce(round(100.0 * done / nullif(total, 0))::int, 0) from course_counted_progress(p_course, p_user)
$$;
create or replace function course_snapshot(p_course uuid) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'title', c.title, 'summary', c.summary,
    'modules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'title', m.title, 'position', m.position,
        'learningObjects', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', lo.id, 'type', lo.type, 'title', lo.title, 'position', lo.position,
            'durationSeconds', lo.duration_seconds, 'skillTags', to_jsonb(lo.skill_tags), 'content', lo.content)
            order by lo.position)
          from learning_objects lo where lo.module_id = m.id), '[]'::jsonb))
        || case when m.branch_point_id is null then '{}'::jsonb
             else jsonb_build_object('branchPointId', m.branch_point_id, 'teaser', m.teaser, 'recommended', m.recommended) end
        order by m.position)
      from course_modules m where m.course_id = c.id), '[]'::jsonb))
  || case when not exists (select 1 from course_branch_points b where b.course_id = c.id) then '{}'::jsonb
       else jsonb_build_object('branchPoints', (
         select jsonb_agg(jsonb_build_object(
           'id', b.id, 'kind', b.kind, 'title', b.title, 'minCount', b.min_count, 'position', b.position,
           'anchorModuleId', b.anchor_module_id, 'anchorLearningObjectId', b.anchor_learning_object_id)
           order by b.position)
         from course_branch_points b where b.course_id = c.id)) end
  from courses c where c.id = p_course
$$;
