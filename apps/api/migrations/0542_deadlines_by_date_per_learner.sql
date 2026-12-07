-- deploy: expand (ADR 0535)
alter table course_class_assignments add column if not exists due_on date;
alter table course_enrollments add column if not exists due_on date;

comment on column course_class_assignments.due_on is
  'The deadline as a date: until 24:00 of that day in each learner''s zone (ADR 0535); due_at is null then.';
comment on column course_enrollments.due_on is
  'The deadline as a date: until 24:00 of that day in the learner''s zone (ADR 0535); due_at is null then.';
create or replace function member_time_zone(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(a.time_zone, a.detected_time_zone, t.time_zone)
  from users u join tenants t on t.id = u.tenant_id left join accounts a on a.id = u.account_id
  where u.id = p_user and u.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
$$;
revoke all on function member_time_zone(uuid) from public;
grant execute on function member_time_zone(uuid) to academy_app;
