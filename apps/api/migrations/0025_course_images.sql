
alter table integration_settings drop constraint integration_settings_provider_check;
alter table integration_settings add constraint integration_settings_provider_check
  check (provider in ('heygen', 'synthesia', 'liveavatar', 'deepl', 'bfl', 'openai', 'pexels', 'pixabay'));
alter table courses add column cover_credit jsonb;
alter table courses add column cover_draft_key text;
