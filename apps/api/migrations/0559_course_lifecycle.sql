-- deploy: expand (ADR 0427)
alter table courses
  add column deactivated_at timestamptz,
  add column deactivated_by uuid references users (id) on delete set null,
  add column archived_at timestamptz,
  add column archive_reason text check (archive_reason in ('author', 'moderation')),
  add column trashed_at timestamptz;
update courses set archive_reason = 'moderation', archived_at = updated_at where status = 'archived';
create policy trash_hidden on courses as restrictive
  using (trashed_at is null or current_setting('app.trash', true) = 'on')
  with check (trashed_at is null or current_setting('app.trash', true) = 'on');

alter table trash_items drop constraint trash_items_kind_check;
alter table trash_items add constraint trash_items_kind_check check (kind in (
  'presentation', 'video', 'whiteboard', 'diagram', 'question_bank', 'slide_design', 'note', 'pro_document', 'pro_deck', 'community_post',
  'learning_object', 'course_module', 'course_file', 'collab_doc', 'mentoring_file', 'live_file', 'translation_document',
  'lab_project', 'git_repo', 'creative_draft', 'course'));
create or replace function course_started(p_course uuid, p_user uuid) returns boolean language sql stable as $$
  select exists (
    select 1 from lo_progress p join learning_objects lo on lo.id = p.learning_object_id
    join course_modules m on m.id = lo.module_id
    where m.course_id = p_course and p.user_id = p_user)
$$;

create or replace function course_access(p_course uuid,p_user uuid) returns boolean language sql stable as $$
  select exists (
    select 1 from courses c where c.id = p_course and c.status = 'published' and c.trashed_at is null and (
      (c.access = 'organisation' and c.price_cents is null and exists (select 1 from users u where u.id = p_user and not u.external)
        and (c.deactivated_at is null or course_started(c.id, p_user)))
      or exists (select 1 from course_enrollments e where e.course_id = c.id and e.user_id = p_user and e.status = 'active')
      or exists (select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id where a.course_id = c.id and m.user_id = p_user
        and (c.deactivated_at is null or m.added_at <= c.deactivated_at or course_started(c.id, p_user)))
      or exists (select 1 from training_requirements r join team_members m on m.team_id = r.team_id where r.course_id = c.id and r.archived_at is null and m.user_id = p_user
        and (c.deactivated_at is null or m.added_at <= c.deactivated_at or course_started(c.id, p_user)))
      or (c.kind = 'course' and program_course_open(c.id,p_user))
      or course_offer_access(c.id,p_user)
    )
  ) and course_knowledge_ok(p_course,p_user)
$$;
alter table training_requirements alter column course_id drop not null, add column course_title text;
alter table training_requirements drop constraint training_requirements_course_id_fkey,
  add constraint training_requirements_course_id_fkey foreign key (course_id) references courses (id) on delete set null;
alter table badges alter column course_id drop not null, add column course_title text;
alter table badges drop constraint badges_course_id_fkey,
  add constraint badges_course_id_fkey foreign key (course_id) references courses (id) on delete set null;
alter table orders add column course_title text;
alter table orders drop constraint orders_course_id_fkey,
  add constraint orders_course_id_fkey foreign key (course_id) references courses (id) on delete set null;
alter table orders drop constraint orders_one_item, add constraint orders_one_item check (
  num_nonnulls(course_id, live_session_id, mentoring_package_id) = 1
  or (course_title is not null and num_nonnulls(course_id, live_session_id, mentoring_package_id) = 0));
alter table course_feature_orders alter column course_id drop not null, add column course_title text;
alter table course_feature_orders drop constraint course_feature_orders_course_id_fkey,
  add constraint course_feature_orders_course_id_fkey foreign key (course_id) references courses (id) on delete set null;
grant delete on audio_episodes, course_audio_items to academy_app;
