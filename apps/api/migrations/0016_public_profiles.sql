alter table users
  add column avatar_key text,
  add column avatar_public boolean not null default false;

create table trainer_profiles (
  user_id     uuid primary key references users (id) on delete cascade,
  tenant_id   uuid not null references tenants (id) on delete cascade,
  listed      boolean not null default false,
  headline    text not null default '',
  bio         text not null default '',
  updated_at  timestamptz not null default now()
);
create index trainer_profiles_listed_idx on trainer_profiles (tenant_id) where listed;
alter table trainer_profiles enable row level security;
create policy tenant_isolation on trainer_profiles
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on trainer_profiles to academy_app;
