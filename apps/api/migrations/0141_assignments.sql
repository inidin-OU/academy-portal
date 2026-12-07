
alter table learning_objects drop constraint learning_objects_type_check;
alter table learning_objects add constraint learning_objects_type_check check
  (type in ('video','reading','quiz','lab','scorm','live_recording','presentation','whiteboard','diagram','session','assignment'));

create table assignment_submissions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  learning_object_id uuid not null references learning_objects (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  attempt integer not null,
  body text not null default '' check (length(body) <= 50000),
  file_name text,
  file_key text,
  file_size bigint,
  submitted_at timestamptz not null default now(),
  status text not null default 'submitted' check (status in ('submitted', 'passed', 'failed', 'returned')),
  rubric_scores jsonb,
  points numeric(8, 2),
  max_points numeric(8, 2),
  feedback text not null default '' check (length(feedback) <= 20000),
  graded_by uuid references users (id) on delete set null,
  graded_at timestamptz,
  course_version_id uuid references course_versions (id) on delete set null,
  unique (learning_object_id, user_id, attempt)
);
create index assignment_submissions_queue_idx on assignment_submissions (tenant_id, submitted_at) where status = 'submitted';

alter table assignment_submissions enable row level security;
create policy tenant_isolation on assignment_submissions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on assignment_submissions to academy_app;
create function version_assignment_submissions() returns trigger language plpgsql as $$
begin
  new.course_version_id := course_version_now((select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = new.learning_object_id));
  return new;
end
$$;
create trigger version_assignment_submissions before insert on assignment_submissions for each row execute function version_assignment_submissions();
