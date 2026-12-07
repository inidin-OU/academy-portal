-- deploy: expand (a move to new host names, ADR 0501; nothing changes until the settings name one)
alter table sso_connections add column address_confirmed_at timestamptz;
alter table passkeys add column rp_id text check (rp_id is null or rp_id ~ '^[a-z0-9.-]+$');
