alter table accounts add column deletion_requested_at timestamptz;
alter table accounts add column deletion_token_hash text;
create index accounts_deletion_due on accounts (deletion_requested_at) where deletion_requested_at is not null;
create unique index accounts_deletion_token on accounts (deletion_token_hash) where deletion_token_hash is not null;
