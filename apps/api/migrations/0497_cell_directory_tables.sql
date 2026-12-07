-- deploy: expand (four tables that the API made at every start now come from a migration too; `create table if not exists`, nothing changes where they exist)
create table if not exists tenant_directory (
  tenant_id   uuid primary key,
  slug        text not null unique,
  cell_id     text not null,
  region      text not null,
  created_at  timestamptz not null default now()
);
create table if not exists sso_domain_directory (
  domain         text primary key,
  tenant_id      uuid not null,
  connection_id  uuid not null,
  cell_id        text not null,
  created_at     timestamptz not null default now()
);
create table if not exists identity_directory (
  email_hash  text not null,
  tenant_id   uuid not null,
  user_id     uuid not null unique,
  cell_id     text not null,
  primary key (email_hash, tenant_id)
);
create table if not exists portal_domain_directory (
  hostname text primary key, tenant_id uuid not null, cell_id text not null,
  valid_until timestamptz not null);
