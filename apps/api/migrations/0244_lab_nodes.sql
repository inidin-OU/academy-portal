create table lab_nodes (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique check (name ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  tenant_id     uuid references tenants(id) on delete restrict,
  class         text not null default 'standard' check (class ~ '^[a-z0-9-]{1,20}$'),
  address       text,
  token_hash    text not null unique,
  status        text not null default 'active' check (status in ('active', 'draining', 'removed')),
  version       text,
  languages     text[] not null default '{}',
  capacity      jsonb,
  last_seen_at  timestamptz,
  created_at    timestamptz not null default now()
);
create table lab_execs (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid references tenants(id) on delete cascade,
  language     text not null,
  request      jsonb not null,
  status       text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  node_id      uuid references lab_nodes(id) on delete set null,
  attempts     int not null default 0,
  lease_until  timestamptz,
  result       jsonb,
  error        text,
  created_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index lab_execs_waiting on lab_execs (created_at) where status in ('queued', 'running');
