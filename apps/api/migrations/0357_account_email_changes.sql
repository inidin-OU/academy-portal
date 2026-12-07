
create table account_email_changes (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references accounts (id) on delete cascade,
  new_email     text not null check (new_email = lower(new_email) and length(new_email) between 3 and 320),
  token_hash    text not null unique,
  expires_at    timestamptz not null,
  created_at    timestamptz not null default now(),
  confirmed_at  timestamptz,
  cancelled_at  timestamptz
);
create unique index account_email_changes_open_idx on account_email_changes (account_id) where confirmed_at is null and cancelled_at is null;
create index account_email_changes_created_idx on account_email_changes (created_at);
