create table lab_environments (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid references tenants (id) on delete cascade,
  key         text not null check (key ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  title       text not null,
  description text not null default '',
  template    boolean not null default false,
  created_by  uuid references accounts (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique nulls not distinct (tenant_id, key)
);

create table lab_environment_versions (
  id             uuid primary key default gen_random_uuid(),
  environment_id uuid not null references lab_environments (id) on delete cascade,
  version        int not null,
  spec           jsonb not null,
  resolution     jsonb not null,
  hash           text not null,
  created_at     timestamptz not null default now(),
  unique (environment_id, version)
);
create index lab_environment_versions_hash on lab_environment_versions (hash);
create table lab_environment_images (
  hash        text primary key,
  image       text not null,
  dockerfile  text not null,
  smoke       jsonb not null default '[]',
  status      text not null default 'pending' check (status in ('pending', 'building', 'ready', 'failed')),
  node_id     uuid references lab_nodes (id) on delete set null,
  lease_until timestamptz,
  error       text,
  log         text,
  built_at    timestamptz,
  created_at  timestamptz not null default now()
);
alter table lab_nodes add column images text[] not null default '{}';
