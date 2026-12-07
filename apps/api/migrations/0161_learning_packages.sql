create table learning_packages (
 id uuid primary key, tenant_id uuid not null references tenants(id) on delete cascade,
 learning_object_id uuid not null references learning_objects(id) on delete cascade,
 manifest jsonb not null, file_count integer not null, bytes bigint not null,
 created_at timestamptz not null default now(), unique(tenant_id,id)
);
create table package_registrations (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade,
 user_id uuid not null references users(id) on delete cascade, package_id uuid not null,
 course_version_id uuid not null references course_versions(id),
 progress jsonb not null default '{}', completed_at timestamptz, created_at timestamptz not null default now(),
 foreign key(tenant_id,package_id) references learning_packages(tenant_id,id) on delete cascade,
 unique(tenant_id,id)
);
create index on package_registrations(user_id,package_id,created_at desc);
create table package_sessions (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade,
 registration_id uuid not null, unit_id text not null, initialized_at timestamptz,
 terminated_at timestamptz, abandoned_at timestamptz, verbs text[] not null default '{}',
 last_timestamp timestamptz, created_at timestamptz not null default now(),
 foreign key(tenant_id,registration_id) references package_registrations(tenant_id,id) on delete cascade,
 unique(tenant_id,id)
);
create table package_statements (
 id uuid primary key, tenant_id uuid not null references tenants(id) on delete cascade,
 session_id uuid not null, statement jsonb not null, stored timestamptz not null default now(),
 foreign key(tenant_id,session_id) references package_sessions(tenant_id,id) on delete cascade
);
create index on package_statements(session_id,stored);
create table package_states (
 tenant_id uuid not null references tenants(id) on delete cascade,
 registration_id uuid not null, unit_id text not null, state_id text not null,
 body bytea not null, content_type text not null, etag text not null, updated_at timestamptz not null default now(),
 primary key(registration_id,unit_id,state_id),
 foreign key(tenant_id,registration_id) references package_registrations(tenant_id,id) on delete cascade
);
do $$ declare n text; begin
 foreach n in array array['learning_packages','package_registrations','package_sessions','package_statements','package_states'] loop
  execute format('alter table %I enable row level security',n);
  execute format('create policy tenant_scope on %I using (tenant_id = current_setting(''app.tenant_id'',true)::uuid) with check (tenant_id = current_setting(''app.tenant_id'',true)::uuid)',n);
  execute format('grant select,insert,update,delete on %I to academy_app',n);
 end loop;
end $$;
