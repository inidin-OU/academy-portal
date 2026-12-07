alter table lab_nodes
  add column tunnel_ip     inet unique,
  add column wg_public_key text unique check (wg_public_key ~ '^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$'),
  add column joined_at     timestamptz;
create table lab_node_joins (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (name ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  tenant_id   uuid references tenants(id) on delete cascade,
  class       text not null default 'standard' check (class ~ '^[a-z0-9-]{1,20}$'),
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  node_id     uuid references lab_nodes(id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index lab_node_joins_open on lab_node_joins (name) where used_at is null;
