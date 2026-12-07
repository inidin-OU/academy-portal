create table calendar_feeds (
  tenant_id     uuid not null references tenants (id) on delete cascade,
  user_id       uuid not null references users (id) on delete cascade,
  token_hash    text not null unique,
  created_at    timestamptz not null default now(),
  last_read_at  timestamptz,
  primary key (tenant_id, user_id)
);
create table outlook_calendars (
  tenant_id      uuid primary key references tenants (id) on delete cascade,
  connection_id  uuid not null references sso_connections (id) on delete cascade,
  last_error     text,
  last_used_at   timestamptz,
  updated_by     uuid references users (id) on delete set null,
  updated_at     timestamptz not null default now()
);
create table outlook_events (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  uid         text not null check (length(uid) <= 200),
  event_id    text not null check (length(event_id) <= 500),
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, user_id, uid)
);

do $$ declare t text; begin
  foreach t in array array['calendar_feeds', 'outlook_calendars', 'outlook_events'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  end loop;
end $$;
grant select, insert, update, delete on calendar_feeds, outlook_calendars, outlook_events to academy_app;
