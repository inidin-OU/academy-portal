
create table commons_api_sources (
  kind        text primary key,
  enabled     boolean not null default false,
  api_key     bytea,
  contact     text,
  settings    jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
