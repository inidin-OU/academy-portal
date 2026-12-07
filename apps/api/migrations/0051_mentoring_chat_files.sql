
create table mentoring_files (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  workspace_id  uuid not null references mentoring_workspaces (id) on delete cascade,
  uploaded_by   uuid references users (id) on delete set null,
  name          text not null check (length(name) between 1 and 200),
  size_bytes    bigint not null,
  storage_key   text not null,
  created_at    timestamptz not null default now()
);
create index mentoring_files_workspace_idx on mentoring_files (workspace_id, created_at desc);

create table mentoring_messages (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  workspace_id  uuid not null references mentoring_workspaces (id) on delete cascade,
  author_id     uuid references users (id) on delete set null,
  body          text not null default '',
  file_id       uuid references mentoring_files (id) on delete set null,
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create index mentoring_messages_workspace_idx on mentoring_messages (workspace_id, created_at desc);
create table mentoring_reads (
  workspace_id  uuid not null references mentoring_workspaces (id) on delete cascade,
  tenant_id     uuid not null references tenants (id) on delete cascade,
  user_id       uuid not null references users (id) on delete cascade,
  last_read_at  timestamptz,
  notified_at   timestamptz,
  primary key (workspace_id, user_id)
);

do $$
declare t text;
begin
  foreach t in array array['mentoring_files', 'mentoring_messages', 'mentoring_reads'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format(
      'create policy mentoring_member on %I as restrictive
         using (mentoring_can_see(workspace_id))
         with check (mentoring_can_see(workspace_id))',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
