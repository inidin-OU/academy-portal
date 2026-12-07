
alter table oauth_codes alter column tenant_id drop not null, alter column user_id drop not null,
  add column account_id uuid references accounts (id) on delete cascade,
  add constraint oauth_codes_owner check (
    (tenant_id is not null and user_id is not null and account_id is null)
    or (tenant_id is null and user_id is null and account_id is not null));

alter table oauth_refresh_tokens alter column tenant_id drop not null, alter column user_id drop not null,
  add column account_id uuid references accounts (id) on delete cascade,
  add constraint oauth_refresh_tokens_owner check (
    (tenant_id is not null and user_id is not null and account_id is null)
    or (tenant_id is null and user_id is null and account_id is not null));
create index oauth_refresh_tokens_account_idx on oauth_refresh_tokens (account_id, client_id) where account_id is not null;

alter table account_access_tokens
  add column client_id uuid references oauth_clients (id) on delete cascade,
  add column oauth_scopes text[]
    check (oauth_scopes is null or (cardinality(oauth_scopes) >= 1 and oauth_scopes <@ array['mcp', 'learn:read', 'learn:write', 'messages', 'purchase']));
create index account_access_tokens_client_idx on account_access_tokens (account_id, client_id) where client_id is not null;
