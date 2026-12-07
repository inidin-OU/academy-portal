alter table live_sessions add column waitlist_enabled boolean not null default false;
create table live_resources (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  kind text not null check(kind in ('room','equipment')),
  name text not null,
  location text not null default '',
  capacity integer check(capacity between 1 and 100000),
  active boolean not null default true,
  unique(tenant_id,id)
);
create table live_session_resources (
  tenant_id uuid not null references tenants(id) on delete cascade,
  session_id uuid not null references live_sessions(id) on delete cascade,
  resource_id uuid not null,
  primary key(session_id,resource_id),
  foreign key(tenant_id,resource_id) references live_resources(tenant_id,id) on delete cascade
);
create index live_session_resources_resource on live_session_resources(tenant_id,resource_id);
create table live_waitlist (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  group_id uuid not null,
  session_id uuid not null references live_sessions(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  source text not null check(source in ('catalog','invite')),
  state text not null default 'waiting' check(state in ('waiting','offered','promoted','cancelled','expired')),
  queued_at timestamptz not null default clock_timestamp(),
  offered_until timestamptz,
  time_zone text,
  revision integer not null default 1,
  unique(group_id,user_id)
);
create index live_waitlist_queue on live_waitlist(tenant_id,group_id,queued_at,id) where state in ('waiting','offered');
create table live_waitlist_mail (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  entry_id uuid not null references live_waitlist(id) on delete cascade,
  revision integer not null,
  state text not null,
  sent_at timestamptz,
  attempts integer not null default 0,
  retry_at timestamptz not null default now(),
  unique(entry_id,revision)
);
do $$ declare t text; begin
  foreach t in array array['live_resources','live_session_resources','live_waitlist','live_waitlist_mail'] loop
    execute format('alter table %I enable row level security',t);
    execute format('create policy tenant_isolation on %I using(tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid) with check(tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',t);
    execute format('grant select,insert,update,delete on %I to academy_app',t);
  end loop;
end $$;
