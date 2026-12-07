create table notifications (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  kind        text not null check (kind in ('submission_graded', 'lab_submission_graded')),
  data        jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index notifications_user_idx on notifications (tenant_id, user_id, created_at desc);
create table notification_settings (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  user_id    uuid not null references users (id) on delete cascade,
  kind       text not null check (kind in ('submission_graded')),
  email      boolean not null,
  primary key (tenant_id, user_id, kind)
);

do $$ declare t text; begin
  foreach t in array array['notifications', 'notification_settings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  end loop;
end $$;
grant select, insert, update, delete on notifications, notification_settings to academy_app;
