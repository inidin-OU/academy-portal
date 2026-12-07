create table platform_ai (
  id          boolean primary key default true check (id),
  enabled     boolean not null default false,
  vendor      text check (vendor in ('anthropic', 'openai', 'mistral', 'gemini', 'compatible')),
  api_key     bytea,
  key_hint    text,
  model       text,
  endpoint    text,
  updated_by  uuid references accounts (id) on delete set null,
  updated_at  timestamptz not null default now()
);
