-- deploy: expand (ADR 0552)

alter table quiz_sessions
  add column state text not null default 'active'
    check (state in ('active', 'submitted', 'expired', 'abandoned')),
  add column rules jsonb,
  add column course_version_id uuid references course_versions (id) on delete set null;
update quiz_sessions set state = 'submitted' where attempt_id is not null;
update quiz_sessions set state = 'expired'
  where state = 'active' and deadline_at is not null
    and ((submitted_at is null and deadline_at + interval '30 seconds' < now())
      or submitted_at > deadline_at + interval '30 seconds');
update quiz_sessions set state = 'abandoned' where state = 'active' and submitted_at is not null;
update quiz_sessions s set state = 'abandoned', submitted_at = now()
from (
  select id, row_number() over (partition by user_id, learning_object_id order by started_at desc, id desc) as n
  from quiz_sessions where state = 'active'
) r
where r.id = s.id and r.n > 1;

create unique index quiz_sessions_one_active_idx on quiz_sessions (user_id, learning_object_id) where state = 'active';
create function quiz_session_state() returns trigger language plpgsql as $$
begin
  if new.state = 'active' and new.submitted_at is not null then
    new.state := case when new.attempt_id is not null then 'submitted' else 'expired' end;
  end if;
  return new;
end
$$;
create trigger quiz_session_state before update of submitted_at on quiz_sessions
  for each row execute function quiz_session_state();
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
  || coalesce((
       select jsonb_build_object('questionBanks', jsonb_agg(jsonb_build_object(
         'id', qb.id, 'title', qb.title,
         'questions', coalesce((
           select jsonb_agg(jsonb_build_object('id', q.id, 'question', q.question) order by q.position)
           from bank_questions q where q.bank_id = qb.id), '[]'::jsonb))
         order by qb.id))
       from question_banks qb
       where qb.id in (
         select case when d.bank ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then d.bank::uuid end
         from learning_objects lo join course_modules m on m.id = lo.module_id
         cross join lateral jsonb_array_elements_text(
           case when jsonb_typeof(lo.content #> '{draw,bankIds}') = 'array' then lo.content #> '{draw,bankIds}'
                else '[]'::jsonb end) d(bank)
         where m.course_id = c.id and lo.type = 'quiz')
       having count(*) > 0), '{}'::jsonb)
  from courses c where c.id = p_course
$$;
create or replace function version_quiz_attempts() returns trigger language plpgsql as $$
declare
  course uuid := (select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = new.learning_object_id);
begin
  if new.course_version_id is not null then
    if not exists (select 1 from course_versions where id = new.course_version_id and course_id = course) then
      raise exception 'course version % is not one of the course of this lesson', new.course_version_id using errcode = '23514';
    end if;
    return new;
  end if;
  new.course_version_id := course_version_now(course);
  return new;
end
$$;

create or replace function version_lo_progress() returns trigger language plpgsql as $$
declare
  course uuid;
begin
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    course := (select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = new.learning_object_id);
    if new.course_version_id is not null and (tg_op = 'INSERT' or new.course_version_id is distinct from old.course_version_id) then
      if not exists (select 1 from course_versions where id = new.course_version_id and course_id = course) then
        raise exception 'course version % is not one of the course of this lesson', new.course_version_id using errcode = '23514';
      end if;
    else
      new.course_version_id := course_version_now(course);
    end if;
  end if;
  return new;
end
$$;
