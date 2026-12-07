
create table account_voices (
  account_id     uuid not null references accounts (id) on delete cascade,
  connection_id  uuid not null references ai_connections (id) on delete cascade,
  voice          text not null check (length(voice) between 1 and 200),
  updated_at     timestamptz not null default now(),
  primary key (account_id, connection_id)
);
grant select, insert, update, delete on account_voices to academy_app;
