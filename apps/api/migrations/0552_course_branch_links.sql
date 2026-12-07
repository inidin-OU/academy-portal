-- deploy: expand (ADR 0552)

alter table course_modules
  add column linked_course_id uuid references courses (id) on delete set null,
  add column linked_version_id uuid references course_versions (id) on delete set null,
  add constraint course_modules_link_on_ways check (linked_course_id is null or branch_point_id is not null),
  add constraint course_modules_link_not_itself check (linked_course_id is distinct from course_id);
create index course_modules_linked_course_idx on course_modules (linked_course_id) where linked_course_id is not null;
create function course_link_ok(p_way uuid) returns boolean language sql stable as $$
  select exists (
    select 1 from course_modules w
    join courses a on a.id = w.course_id
    join courses b on b.id = w.linked_course_id
    join course_versions v on v.id = w.linked_version_id and v.course_id = b.id
    where w.id = p_way and w.branch_point_id is not null
      and b.tenant_id = a.tenant_id and b.status = 'published' and b.kind = 'course' and b.price_cents is null
      and b.owner_user_id is null and b.owner_account_id is null
      and not exists (
        select 1 from course_offer_courses oc join course_offers o on o.id = oc.offer_id
        where oc.course_id = b.id and o.status <> 'archived')
      and not exists (
        select 1 from program_courses pc
        join program_blocks pb on pb.id = pc.block_id
        join courses p on p.id = pb.program_id
        where pc.course_id = b.id and (
          p.price_cents is not null
          or exists (select 1 from course_offer_courses oc join course_offers o on o.id = oc.offer_id
                     where oc.course_id = p.id and o.status <> 'archived')))
  )
$$;
create function course_link_lessons(p_way uuid) returns setof uuid language sql stable as $$
  select (l ->> 'id')::uuid
  from course_modules w
  join course_versions v on v.id = w.linked_version_id
  cross join lateral jsonb_array_elements(v.snapshot -> 'modules') with ordinality m(module, mo)
  cross join lateral jsonb_array_elements(m.module -> 'learningObjects') with ordinality x(l, lo)
  where w.id = p_way and course_link_ok(p_way) and m.module -> 'branchPointId' is null
    and exists (select 1 from learning_objects e where e.id = (l ->> 'id')::uuid)
  order by mo, lo
$$;
create function linked_lesson_courses(p_lo uuid, p_user uuid)
returns table (course_id uuid, way_id uuid, version_id uuid) language sql stable as $$
  select a.id, w.id, w.linked_version_id
  from course_modules w
  join courses a on a.id = w.course_id and a.status = 'published'
  where w.linked_course_id is not null
    and p_lo in (select course_link_lessons(w.id))
    and course_access(a.id, p_user)
    and course_knowledge_ok(w.linked_course_id, p_user)
  order by a.id
$$;
create function course_lesson_ids(p_course uuid) returns setof uuid language sql stable as $$
  select lo.id from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = p_course
  union
  select course_link_lessons(w.id) from course_modules w where w.course_id = p_course and w.linked_course_id is not null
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
    where m.course_id = p_course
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
        || case when m.linked_course_id is null then '{}'::jsonb
             else jsonb_build_object('linkedCourseId', m.linked_course_id, 'linkedVersionId', m.linked_version_id) end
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
alter table assignment_submissions add column course_id uuid references courses (id) on delete set null;
create table linked_lesson_progress (
  tenant_id uuid not null references tenants (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  learning_object_id uuid not null references learning_objects (id) on delete cascade,
  course_id uuid not null references courses (id) on delete cascade,
  first_at timestamptz not null default now(),
  primary key (user_id, learning_object_id, course_id)
);
alter table linked_lesson_progress enable row level security;
create policy tenant_isolation on linked_lesson_progress
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on linked_lesson_progress to academy_app;
