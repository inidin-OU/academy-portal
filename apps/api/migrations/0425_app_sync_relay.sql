
create table app_sync_vaults (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null unique references accounts (id) on delete cascade,
  bytes         bigint not null default 0 check (bytes >= 0),
  snapshot_generation int not null default 0 check (snapshot_generation >= 0),
  snapshot_bytes int,
  snapshot_sha256 text check (snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  snapshot_covers jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  last_write_at timestamptz not null default now(),
  last_used_at  timestamptz not null default now()
);

create table app_sync_ops (
  n          bigserial primary key,
  vault_id   uuid not null references app_sync_vaults (id) on delete cascade,
  author     uuid not null,
  seq        bigint not null check (seq >= 1),
  bytes      int not null check (bytes between 1 and 1048576),
  sha256     text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  pruned     boolean not null default false,
  created_at timestamptz not null default now(),
  unique (vault_id, author, seq)
);
create index app_sync_ops_vault_idx on app_sync_ops (vault_id, n);

create table app_sync_envelopes (
  id          uuid primary key default gen_random_uuid(),
  vault_id    uuid not null references app_sync_vaults (id) on delete cascade,
  to_device   uuid not null references app_devices (id) on delete cascade,
  from_device uuid not null,
  body        bytea not null check (octet_length(body) between 1 and 65536),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days'
);
create index app_sync_envelopes_to_idx on app_sync_envelopes (to_device, created_at);

grant select, insert, update, delete on app_sync_vaults, app_sync_ops, app_sync_envelopes to academy_app;
grant usage on sequence app_sync_ops_n_seq to academy_app;
