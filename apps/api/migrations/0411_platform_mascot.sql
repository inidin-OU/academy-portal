
create table platform_mascot (
  id               boolean primary key default true check (id),
  name             text not null check (length(name) between 1 and 60),
  spoken_name      text not null check (length(spoken_name) between 1 and 60),
  manifest         jsonb check (manifest is null or jsonb_typeof(manifest) = 'object'),
  version          text check (version ~ '^[a-z0-9]{1,24}$'),
  pending_manifest jsonb check (pending_manifest is null or jsonb_typeof(pending_manifest) = 'object'),
  pending_version  text check (pending_version ~ '^[a-z0-9]{1,24}$'),
  updated_by       uuid references accounts (id) on delete set null,
  updated_at       timestamptz not null default now(),
  check ((manifest is null) = (version is null)),
  check ((pending_manifest is null) = (pending_version is null))
);
create table platform_mascot_files (
  version      text not null check (version ~ '^[a-z0-9]{1,24}$'),
  name         text not null check (name ~ '^[a-z0-9.-]{1,80}\.(webp|png|webm)$'),
  content_type text not null check (content_type in ('image/webp', 'image/png', 'video/webm')),
  bytes        bytea not null check (octet_length(bytes) between 1 and 819200),
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size    int not null check (byte_size between 1 and 819200),
  updated_at   timestamptz not null default now(),
  primary key (version, name)
);
alter table tenants add column mascot text not null default 'operator' check (mascot in ('operator', 'neutral'));
grant update (mascot) on tenants to academy_app;
grant select on platform_mascot, platform_mascot_files to academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, update, delete on platform_mascot, platform_mascot_files to academy_admin_core;
  end if;
end $$;
