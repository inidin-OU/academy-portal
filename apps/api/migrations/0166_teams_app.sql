create table teams_apps (
  tenant_id      uuid primary key references tenants (id) on delete cascade,
  connection_id  uuid not null references sso_connections (id) on delete cascade,
  app_id         uuid not null unique default gen_random_uuid(),
  activity       boolean not null default false,
  version        integer not null default 1,
  updated_by     uuid references users (id) on delete set null,
  updated_at     timestamptz not null default now()
);

create table teams_members (
  tenant_id      uuid not null references tenants (id) on delete cascade,
  user_id        uuid not null references users (id) on delete cascade,
  aad_object_id  text not null check (length(aad_object_id) <= 100),
  seen_at        timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

do $$ declare t text; begin
  foreach t in array array['teams_apps', 'teams_members'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  end loop;
end $$;
grant select, insert, update, delete on teams_apps, teams_members to academy_app;
