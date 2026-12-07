alter table users add column employment_field_sources jsonb not null default '{}'
  check (jsonb_typeof(employment_field_sources) = 'object');
