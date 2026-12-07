
create table scorm_packages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  learning_object_id uuid not null references learning_objects (id) on delete cascade,
  title text not null,
  scos jsonb not null,
  file_count integer not null,
  bytes bigint not null,
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index scorm_packages_lo_idx on scorm_packages (learning_object_id, created_at desc);

create table scorm_attempts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  learning_object_id uuid not null references learning_objects (id) on delete cascade,
  package_id uuid not null references scorm_packages (id) on delete cascade,
  sco text not null,
  course_version_id uuid references course_versions (id) on delete set null,
  lesson_status text not null default 'not attempted'
    check (lesson_status in ('passed', 'completed', 'failed', 'incomplete', 'browsed', 'not attempted')),
  score_raw numeric(8, 3),
  score_min numeric(8, 3),
  score_max numeric(8, 3),
  lesson_location text not null default '' check (length(lesson_location) <= 255),
  suspend_data text not null default '' check (length(suspend_data) <= 4096),
  total_seconds integer not null default 0,
  commits integer not null default 0,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (user_id, package_id, sco)
);
create index scorm_attempts_lo_idx on scorm_attempts (learning_object_id, user_id);
create table scorm_commits (
  id bigserial primary key,
  tenant_id uuid not null references tenants (id) on delete cascade,
  attempt_id uuid not null references scorm_attempts (id) on delete cascade,
  at timestamptz not null default now(),
  lesson_status text not null,
  score_raw numeric(8, 3),
  session_seconds integer not null default 0
);
create index scorm_commits_attempt_idx on scorm_commits (attempt_id, at);

do $$
declare t text;
begin
  foreach t in array array['scorm_packages', 'scorm_attempts', 'scorm_commits'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
grant usage on sequence scorm_commits_id_seq to academy_app;
create function version_scorm_attempts() returns trigger language plpgsql as $$
begin
  new.course_version_id := course_version_now((select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = new.learning_object_id));
  return new;
end
$$;
create trigger version_scorm_attempts before insert on scorm_attempts for each row execute function version_scorm_attempts();
