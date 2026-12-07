alter table skills add constraint skills_tenant_id_id_unique unique(tenant_id,id);
create table job_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null, description text not null default '',
  active boolean not null default true, revision integer not null default 1 check(revision > 0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(tenant_id,id)
);
create table job_profile_targets (
  tenant_id uuid not null references tenants(id) on delete cascade,
  profile_id uuid not null, skill_id uuid not null,
  level integer not null check(level between 1 and 5),
  primary key(profile_id,skill_id),
  foreign key(tenant_id,profile_id) references job_profiles(tenant_id,id) on delete cascade,
  foreign key(tenant_id,skill_id) references skills(tenant_id,id)
);
create table job_profile_assignments (
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid primary key, profile_id uuid not null,
  assigned_by uuid references users(id) on delete set null,
  assigned_at timestamptz not null default now(),
  foreign key(tenant_id,user_id) references users(tenant_id,id) on delete cascade,
  foreign key(tenant_id,profile_id) references job_profiles(tenant_id,id)
);
create index job_profile_assignments_profile on job_profile_assignments(tenant_id,profile_id);
create table skill_assessments (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null, skill_id uuid not null,
  level integer not null check(level between 0 and 5), reason text not null,
  assessor_id uuid references users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(), valid_until date,
  withdrawn_at timestamptz, withdrawn_by uuid references users(id) on delete set null, withdrawal_reason text,
  check(assessor_id is null or assessor_id <> user_id),
  foreign key(tenant_id,user_id) references users(tenant_id,id) on delete cascade,
  foreign key(tenant_id,skill_id) references skills(tenant_id,id)
);
create index skill_assessments_latest on skill_assessments(tenant_id,user_id,skill_id,seq desc);
do $$ declare t text; begin
  foreach t in array array['job_profiles','job_profile_targets','job_profile_assignments','skill_assessments'] loop
    execute format('alter table %I enable row level security',t);
    execute format('create policy tenant_isolation on %I using(tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid) with check(tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',t);
    execute format('grant select,insert,update,delete on %I to academy_app',t);
  end loop;
end $$;
grant usage,select on sequence skill_assessments_seq_seq to academy_app;
