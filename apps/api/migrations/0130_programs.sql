
alter table courses add column kind text not null default 'course' check (kind in ('course', 'program'));

create table program_blocks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  program_id uuid not null references courses (id) on delete cascade,
  position integer not null,
  title text not null default '' check (length(title) <= 200),
  kind text not null default 'required' check (kind in ('required', 'elective')),
  min_count integer check (min_count >= 1),
  locked boolean not null default false,
  unique (program_id, position)
);

create table program_courses (
  tenant_id uuid not null references tenants (id) on delete cascade,
  block_id uuid not null references program_blocks (id) on delete cascade,
  course_id uuid not null references courses (id) on delete cascade,
  position integer not null,
  primary key (block_id, course_id)
);
create index program_courses_course_idx on program_courses (course_id);

do $$
declare t text;
begin
  foreach t in array array['program_blocks', 'program_courses'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create function course_completed_at(p_course uuid, p_user uuid) returns timestamptz language sql stable as $$
  select case when count(*) > 0 and count(*) = count(p.learning_object_id) filter (where p.status = 'completed')
    then max(p.completed_at) end
  from learning_objects lo join course_modules m on m.id = lo.module_id
  left join lo_progress p on p.learning_object_id = lo.id and p.user_id = p_user
  where m.course_id = p_course
$$;
create function program_block_done(p_block uuid, p_user uuid, p_since timestamptz) returns boolean language sql stable as $$
  select count(*) filter (where course_completed_at(pc.course_id, p_user) >= coalesce(p_since, '-infinity'::timestamptz))
    >= coalesce(b.min_count, case when b.kind = 'required' then count(*) else 1 end)
    and count(*) > 0
  from program_blocks b join program_courses pc on pc.block_id = b.id
  where b.id = p_block
  group by b.id, b.min_count, b.kind
$$;

create function program_done(p_program uuid, p_user uuid, p_since timestamptz) returns boolean language sql stable as $$
  select count(*) > 0 and bool_and(coalesce(program_block_done(b.id, p_user, p_since), false))
  from program_blocks b where b.program_id = p_program
$$;
create function program_course_open(p_course uuid, p_user uuid) returns boolean language sql stable as $$
  select exists (
    select 1 from program_courses pc join program_blocks b on b.id = pc.block_id
    join courses p on p.id = b.program_id and p.kind = 'program'
    where pc.course_id = p_course and course_access(p.id, p_user)
      and (not b.locked or not exists (
        select 1 from program_blocks prev where prev.program_id = b.program_id and prev.position < b.position
          and not coalesce(program_block_done(prev.id, p_user, null), false)))
  )
$$;

create or replace function course_access(p_course uuid, p_user uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from courses c
    where c.id = p_course and c.status = 'published' and (
      (c.access = 'organisation' and c.price_cents is null and exists (select 1 from users u where u.id = p_user and not u.external))
      or exists (select 1 from course_enrollments e where e.course_id = c.id and e.user_id = p_user and e.status = 'active')
      or exists (
        select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id
        where a.course_id = c.id and m.user_id = p_user
      )
      or exists (
        select 1 from training_requirements r join team_members m on m.team_id = r.team_id
        where r.course_id = c.id and r.archived_at is null and m.user_id = p_user
      )
      or (c.kind = 'course' and program_course_open(c.id, p_user))
    )
  ) and course_knowledge_ok(p_course, p_user)
$$;
