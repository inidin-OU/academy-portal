
alter table generation_run_stages
  add column models jsonb not null default '{}'::jsonb,
  add column fallbacks jsonb not null default '[]'::jsonb;
