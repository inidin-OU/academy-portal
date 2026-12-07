
create table app_devices (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid references tenants (id) on delete cascade,
  user_id      uuid references users (id) on delete cascade,
  account_id   uuid references accounts (id) on delete cascade,
  client_id    uuid not null references oauth_clients (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 60),
  platform     text not null check (platform in ('android', 'ios', 'macos', 'windows', 'linux')),
  app_version  text not null check (char_length(app_version) between 1 and 20),
  dpop_jkt     text not null check (dpop_jkt ~ '^[A-Za-z0-9_-]{43}$'),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at   timestamptz,
  constraint app_devices_owner check (
    (tenant_id is not null and user_id is not null and account_id is null)
    or (tenant_id is null and user_id is null and account_id is not null))
);
create index app_devices_user_idx on app_devices (user_id) where user_id is not null;
create index app_devices_account_idx on app_devices (account_id) where account_id is not null;

alter table app_devices enable row level security;
create policy tenant_isolation on app_devices
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on app_devices to academy_app;
alter table oauth_refresh_tokens add column device_id uuid references app_devices (id) on delete cascade;
alter table access_tokens add column device_id uuid references app_devices (id) on delete cascade;
alter table account_access_tokens add column device_id uuid references app_devices (id) on delete cascade;
create index oauth_refresh_tokens_device_idx on oauth_refresh_tokens (device_id) where device_id is not null;
create index access_tokens_device_idx on access_tokens (device_id) where device_id is not null;
create index account_access_tokens_device_idx on account_access_tokens (device_id) where device_id is not null;
