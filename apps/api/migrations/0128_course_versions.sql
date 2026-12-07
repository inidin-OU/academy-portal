
create table course_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  course_id uuid not null references courses (id) on delete cascade,
  number integer not null check (number > 0),
  published_at timestamptz not null default now(),
  published_by uuid references users (id) on delete set null,
  snapshot jsonb not null,
  content_hash text not null,
  change_note text not null default '' check (length(change_note) <= 2000),
  retrain boolean not null default false,
  retrain_due_days integer check (retrain_due_days between 1 and 730),
  automatic boolean not null default false,
  backfilled boolean not null default false,
  unique (course_id, number)
);
create index course_versions_course_idx on course_versions (course_id, number desc);

alter table course_versions enable row level security;
create policy tenant_isolation on course_versions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert on course_versions to academy_app;

alter table lo_progress add column course_version_id uuid references course_versions (id) on delete set null;
alter table quiz_attempts add column course_version_id uuid references course_versions (id) on delete set null;
alter table training_records
  add column course_version_id uuid references course_versions (id) on delete set null,
  add column course_version_number integer,
  add column mixed_versions boolean not null default false,
  add column version_unknown boolean not null default false;
create function course_snapshot(p_course uuid) returns jsonb language sql stable as $$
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
        order by m.position)
      from course_modules m where m.course_id = c.id), '[]'::jsonb))
  from courses c where c.id = p_course
$$;
create function current_course_version(p_course uuid) returns uuid language sql stable as $$
  select id from course_versions where course_id = p_course order by number desc limit 1
$$;
create function course_version_now(p_course uuid) returns uuid language plpgsql as $$
declare
  last course_versions;
  snap jsonb;
  h text;
  made uuid;
begin
  if not exists (select 1 from courses where id = p_course and status = 'published') then
    return current_course_version(p_course);
  end if;
  perform pg_advisory_xact_lock(hashtext('course_version:' || p_course));
  select * into last from course_versions where course_id = p_course order by number desc limit 1;
  snap := course_snapshot(p_course);
  h := md5(snap::text);
  if found and last.content_hash = h then return last.id; end if;
  insert into course_versions (tenant_id, course_id, number, snapshot, content_hash, automatic)
  select c.tenant_id, c.id, coalesce(last.number, 0) + 1, snap, h, true from courses c where c.id = p_course
  returning id into made;
  return made;
end
$$;
create function in_course_version(p_id uuid) returns boolean language sql stable as $$
  select exists (select 1 from course_versions where snapshot::text like '%' || p_id::text || '%')
$$;
create function record_course_version(p_course uuid, p_actor uuid, p_note text, p_retrain boolean, p_due_days integer)
returns integer language plpgsql as $$
declare
  snap jsonb := course_snapshot(p_course);
  h text := md5(snap::text);
  last course_versions;
  n integer;
begin
  perform pg_advisory_xact_lock(hashtext('course_version:' || p_course));
  select * into last from course_versions where course_id = p_course order by number desc limit 1;
  if found and last.content_hash = h and not p_retrain and coalesce(p_note, '') = '' then return null; end if;
  n := coalesce(last.number, 0) + 1;
  insert into course_versions (tenant_id, course_id, number, published_by, snapshot, content_hash, change_note, retrain, retrain_due_days)
  select c.tenant_id, c.id, n, p_actor, snap, h, coalesce(p_note, ''), p_retrain, p_due_days from courses c where c.id = p_course;
  return n;
end
$$;

create function version_lo_progress() returns trigger language plpgsql as $$
begin
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    new.course_version_id := course_version_now((select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = new.learning_object_id));
  end if;
  return new;
end
$$;
create trigger version_lo_progress before insert or update of status on lo_progress for each row execute function version_lo_progress();

create function version_quiz_attempts() returns trigger language plpgsql as $$
begin
  new.course_version_id := course_version_now((select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = new.learning_object_id));
  return new;
end
$$;
create trigger version_quiz_attempts before insert on quiz_attempts for each row execute function version_quiz_attempts();
create function version_training_records() returns trigger language plpgsql as $$
declare
  course uuid;
  v uuid;
begin
  if new.status = 'completed' and new.evidence_kind = 'course' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    select q.course_id into course from training_requirements q where q.id = new.requirement_id;
    v := course_version_now(course);
    new.course_version_id := v;
    new.course_version_number := (select number from course_versions where id = v);
    new.mixed_versions := v is not null and exists (
      select 1 from lo_progress p join learning_objects lo on lo.id = p.learning_object_id join course_modules m on m.id = lo.module_id
      where m.course_id = course and p.user_id = new.user_id and p.status = 'completed' and p.course_version_id is not null and p.course_version_id <> v
    );
    new.version_unknown := v is not null and exists (
      select 1 from lo_progress p join learning_objects lo on lo.id = p.learning_object_id join course_modules m on m.id = lo.module_id
      where m.course_id = course and p.user_id = new.user_id and p.status = 'completed' and p.course_version_id is null
    );
  end if;
  return new;
end
$$;
create trigger version_training_records before insert or update of status on training_records for each row execute function version_training_records();
insert into course_versions (tenant_id, course_id, number, published_at, snapshot, content_hash, change_note, backfilled)
select c.tenant_id, c.id, 1, now(), course_snapshot(c.id), md5(course_snapshot(c.id)::text), '', true
from courses c where c.status = 'published';
