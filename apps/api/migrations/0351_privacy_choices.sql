alter table accounts add column privacy_choices jsonb not null default '{}'::jsonb
  check (jsonb_typeof(privacy_choices) = 'object');
alter table users add column privacy_choices jsonb not null default '{}'::jsonb
  check (jsonb_typeof(privacy_choices) = 'object');
