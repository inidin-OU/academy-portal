create table platform_admins (
  account_id  uuid primary key references accounts (id) on delete cascade,
  added_by    uuid references accounts (id) on delete set null,
  created_at  timestamptz not null default now()
);
create table platform_settings (
  key         text primary key,
  value       jsonb not null,
  updated_by  uuid references accounts (id) on delete set null,
  updated_at  timestamptz not null default now()
);
create table platform_audit_log (
  seq         bigint primary key,
  actor_id    uuid,
  action      text not null,
  target      text,
  details     jsonb not null default '{}',
  created_at  timestamptz not null,
  prev_hash   text not null,
  hash        text not null
);
