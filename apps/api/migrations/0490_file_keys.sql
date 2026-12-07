-- deploy: expand
create table file_keys (
  id            uuid primary key default gen_random_uuid(),
  source        text not null check (source in ('platform', 'okms')),
  ref           text check ((source = 'okms') = (ref is not null)),
  wrapped       bytea not null,
  status        text not null default 'active' check (status in ('active', 'retired')),
  created_at    timestamptz not null default now(),
  rewrapped_at  timestamptz
);
create unique index file_keys_one_active on file_keys ((true)) where status = 'active';
grant select, insert, update on file_keys to academy_app;
