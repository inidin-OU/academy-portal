create table account_access_tokens (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references accounts (id) on delete cascade,
  name          text not null,
  token_hash    text not null unique,
  prefix        text not null,
  read_only     boolean not null default false,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  expires_at    timestamptz,
  revoked_at    timestamptz
);
create index account_access_tokens_account_idx on account_access_tokens (account_id);
