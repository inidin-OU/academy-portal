-- backup before: pricing_plans

create table tenant_mascot (
  tenant_id        uuid primary key references tenants (id) on delete cascade,
  name             text not null check (length(name) between 1 and 60),
  spoken_name      text not null check (length(spoken_name) between 1 and 60),
  manifest         jsonb check (manifest is null or jsonb_typeof(manifest) = 'object'),
  version          text check (version ~ '^[a-z0-9]{1,24}$'),
  pending_manifest jsonb check (pending_manifest is null or jsonb_typeof(pending_manifest) = 'object'),
  pending_version  text check (pending_version ~ '^[a-z0-9]{1,24}$'),
  rights_by        uuid references users (id) on delete set null,
  rights_at        timestamptz,
  pending_rights_by uuid references users (id) on delete set null,
  pending_rights_at timestamptz,
  updated_by       uuid references users (id) on delete set null,
  updated_at       timestamptz not null default now(),
  check ((manifest is null) = (version is null)),
  check ((pending_manifest is null) = (pending_version is null)),
  check (version is null or pending_version is null or version <> pending_version)
);
create table tenant_mascot_files (
  tenant_id    uuid not null references tenant_mascot (tenant_id) on delete cascade,
  version      text not null check (version ~ '^[a-z0-9]{1,24}$'),
  name         text not null check (name ~ '^[a-z0-9.-]{1,80}\.(webp|png|webm)$'),
  content_type text not null check (content_type in ('image/webp', 'image/png', 'video/webm')),
  bytes        bytea not null check (octet_length(bytes) between 1 and 819200),
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size    int not null check (byte_size between 1 and 819200),
  updated_at   timestamptz not null default now(),
  primary key (tenant_id, version, name)
);
alter table tenant_mascot enable row level security;
create policy tenant_isolation on tenant_mascot
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
alter table tenant_mascot_files enable row level security;
create policy tenant_isolation on tenant_mascot_files
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on tenant_mascot, tenant_mascot_files to academy_app;
alter table tenants drop constraint tenants_mascot_check;
alter table tenants add constraint tenants_mascot_check check (mascot in ('operator', 'own', 'neutral'));
alter table pricing_plans add column features text[] not null default '{}' check (features <@ array['own_mascot']::text[]);
update pricing_plans set features = array['own_mascot'] where key in ('business', 'enterprise');
