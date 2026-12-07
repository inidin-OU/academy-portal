create table relay_nodes (
  id               uuid primary key default gen_random_uuid(),
  name             text not null unique check (name ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  region           text not null check (region ~ '^[a-z0-9-]{1,40}$'),
  public_url       text not null check (public_url ~ '^wss?://[^/?#]+$'),
  capacity         int not null check (capacity between 1 and 10000),
  public_key       text not null check (length(public_key) between 40 and 200),
  enabled          boolean not null default true,
  version          text check (length(version) <= 40),
  active_sessions  int not null default 0 check (active_sessions >= 0),
  last_seen_at     timestamptz not null default now(),
  created_at       timestamptz not null default now()
);
create table relay_sessions (
  id             uuid primary key,
  node_id        uuid not null references relay_nodes (id) on delete cascade,
  tenant_id      uuid references tenants (id) on delete cascade,
  user_id        uuid not null,
  provider       text not null check (provider in ('openai', 'mistral')),
  mode           text not null check (mode in ('live_conversation', 'live_transcription')),
  upstream_host  text not null check (length(upstream_host) between 1 and 253),
  ticket_hash    text check (ticket_hash ~ '^[0-9a-f]{64}$'),
  credential     text check (length(credential) <= 20000),
  connect_by     timestamptz not null,
  max_seconds    int not null check (max_seconds between 1 and 7200),
  created_at     timestamptz not null default now(),
  connected_at   timestamptz,
  ended_at       timestamptz,
  seconds        int check (seconds >= 0),
  frames_in      bigint check (frames_in >= 0),
  frames_out     bigint check (frames_out >= 0),
  end_reason     text check (end_reason ~ '^[a-z_]{1,40}$')
);
create index relay_sessions_open_idx on relay_sessions (user_id) where ended_at is null;
create index relay_sessions_created_idx on relay_sessions (created_at);
revoke all on relay_nodes, relay_sessions from academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_relay') then
    grant select, insert on relay_nodes to academy_relay;
    grant update (region, public_url, capacity, public_key, version, active_sessions, last_seen_at) on relay_nodes to academy_relay;
    grant select on relay_sessions to academy_relay;
    grant update (ticket_hash, credential, connected_at, ended_at, seconds, frames_in, frames_out, end_reason) on relay_sessions to academy_relay;
  end if;
end $$;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, update on relay_nodes to academy_admin_core;
    grant select on relay_sessions to academy_admin_core;
  end if;
end $$;
