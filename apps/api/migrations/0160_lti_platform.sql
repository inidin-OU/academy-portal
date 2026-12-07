alter table learning_objects drop constraint learning_objects_type_check;
alter table learning_objects add constraint learning_objects_type_check check
  (type in ('video','reading','quiz','lab','scorm','live_recording','presentation','whiteboard','diagram','session','assignment','policy','external'));

create table learning_tools (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  login_url text not null,
  redirect_uris text[] not null,
  public_keys jsonb not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique(tenant_id,id)
);
create table lti_subjects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  tool_id uuid not null,
  user_id uuid not null references users(id) on delete cascade,
  unique(tool_id,user_id),
  foreign key(tenant_id,tool_id) references learning_tools(tenant_id,id) on delete cascade
);
create table lti_resource_attempts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  tool_id uuid not null,
  user_id uuid not null references users(id) on delete cascade,
  subject_id uuid not null references lti_subjects(id) on delete cascade,
  learning_object_id uuid not null references learning_objects(id) on delete cascade,
  course_version_id uuid not null references course_versions(id),
  content jsonb not null,
  launched_at timestamptz,
  score double precision,
  activity_progress text,
  grading_progress text,
  score_timestamp timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key(tenant_id,tool_id) references learning_tools(tenant_id,id)
);
create index on lti_resource_attempts(user_id,learning_object_id,created_at);
do $$ declare n text; begin
  foreach n in array array['learning_tools','lti_subjects','lti_resource_attempts'] loop
    execute format('alter table %I enable row level security',n);
    execute format('create policy tenant_scope on %I using (tenant_id = current_setting(''app.tenant_id'',true)::uuid) with check (tenant_id = current_setting(''app.tenant_id'',true)::uuid)',n);
    execute format('grant select,insert,update,delete on %I to academy_app',n);
  end loop;
end $$;
