
alter table auth_tokens
  add column account_id uuid references accounts (id) on delete cascade,
  alter column tenant_id drop not null,
  alter column user_id drop not null,
  drop constraint auth_tokens_purpose_check,
  add constraint auth_tokens_purpose_check check (purpose in ('magic', 'reset', 'invite', 'welcome')),
  add constraint auth_tokens_owner_check check ((user_id is null) <> (account_id is null));
create index auth_tokens_account_idx on auth_tokens (account_id, purpose);
