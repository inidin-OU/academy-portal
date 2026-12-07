
create table companion_models (
  id               text primary key check (id ~ '^[a-z0-9][a-z0-9._-]{0,79}$'),
  display_name     text not null check (length(display_name) between 1 and 120),
  family           text not null check (family ~ '^[a-z0-9][a-z0-9._-]{0,59}$'),
  format           text not null check (format in ('gguf')),
  provider         text not null check (length(provider) between 1 and 120),
  license_spdx     text not null check (license_spdx ~ '^[A-Za-z0-9.+-]{1,60}$'),
  license_url      text not null check (license_url ~ '^https://' and length(license_url) <= 500),
  model_card_url   text check (model_card_url ~ '^https://' and length(model_card_url) <= 500),
  min_ram_mb       int not null check (min_ram_mb between 512 and 65536),
  file_name        text not null check (file_name ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,159}\.gguf$'),
  size_bytes       bigint not null check (size_bytes between 1 and 20000000000),
  sha256           text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  source_url       text not null check (source_url ~ '^https://' and length(source_url) <= 1000),
  listed           boolean not null default false,
  state            text not null default 'pending' check (state in ('pending', 'fetching', 'ready', 'failed')),
  fetched_bytes    bigint not null default 0 check (fetched_bytes >= 0),
  fetch_started_at timestamptz,
  fetched_at       timestamptz,
  error            text check (length(error) <= 500),
  updated_by       uuid references accounts (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create table companion_model_cleanup (
  object_key text primary key,
  queued_at  timestamptz not null default now()
);
create table companion_catalog_state (
  id      boolean primary key default true check (id),
  version bigint not null default 0
);
insert into companion_catalog_state default values;
create function companion_models_changed() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if tg_op = 'DELETE' then
    insert into companion_model_cleanup (object_key)
      values ('companion-models/' || old.id || '/' || left(old.sha256, 16)) on conflict do nothing;
  elsif tg_op = 'UPDATE' then
    if (new.file_name, new.size_bytes, new.sha256, new.source_url) is distinct from (old.file_name, old.size_bytes, old.sha256, old.source_url) then
      insert into companion_model_cleanup (object_key)
        values ('companion-models/' || old.id || '/' || left(old.sha256, 16)) on conflict do nothing;
      new.state := 'pending';
      new.fetched_bytes := 0;
      new.fetch_started_at := null;
      new.fetched_at := null;
      new.error := null;
    end if;
    if (to_jsonb(new) - 'fetched_bytes' - 'fetch_started_at') = (to_jsonb(old) - 'fetched_bytes' - 'fetch_started_at') then
      return new;
    end if;
  end if;
  update companion_catalog_state set version = greatest(version + 1, floor(extract(epoch from now()))::bigint);
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger companion_models_changed before insert or update or delete on companion_models
  for each row execute function companion_models_changed();
create table companion_catalog_keys (
  kid         text primary key check (kid ~ '^[A-Za-z0-9_-]{8,64}$'),
  private_key bytea not null,
  public_jwk  jsonb not null check (jsonb_typeof(public_jwk) = 'object'),
  created_at  timestamptz not null default now(),
  retired_at  timestamptz
);
create unique index companion_catalog_keys_one_active on companion_catalog_keys ((true)) where retired_at is null;
grant select, update (state, fetched_bytes, fetch_started_at, fetched_at, error) on companion_models to academy_app;
grant select, delete on companion_model_cleanup to academy_app;
grant select on companion_catalog_state to academy_app;
grant select, insert on companion_catalog_keys to academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, delete on companion_models to academy_admin_core;
    grant update (display_name, family, format, provider, license_spdx, license_url, model_card_url, min_ram_mb,
      file_name, size_bytes, sha256, source_url, listed, state, error, updated_by, updated_at) on companion_models to academy_admin_core;
    grant select on companion_model_cleanup, companion_catalog_state to academy_admin_core;
    grant select (kid, public_jwk, created_at, retired_at) on companion_catalog_keys to academy_admin_core;
  end if;
end $$;

