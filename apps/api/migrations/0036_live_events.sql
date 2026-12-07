
alter table live_sessions
  add column duration_minutes int not null default 60 check (duration_minutes between 5 and 1440),
  add column visibility text not null default 'internal' check (visibility in ('internal', 'public', 'invite')),
  add column capacity int check (capacity between 1 and 100000),
  add column invite_code text not null default replace(gen_random_uuid()::text, '-', '');
create unique index live_sessions_invite_idx on live_sessions (tenant_id, invite_code);
create index live_sessions_public_idx on live_sessions (tenant_id, scheduled_start) where visibility = 'public';
create table live_registrations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  session_id  uuid not null references live_sessions (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  source      text not null check (source in ('catalog', 'invite', 'purchase')),
  status      text not null default 'active' check (status in ('active', 'cancelled')),
  created_at  timestamptz not null default now(),
  cancelled_at timestamptz,
  unique (session_id, user_id)
);
create index live_registrations_user_idx on live_registrations (tenant_id, user_id);
create table live_session_presenters (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  session_id  uuid not null references live_sessions (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  primary key (session_id, user_id)
);

do $$
declare t text;
begin
  foreach t in array array['live_registrations', 'live_session_presenters'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
