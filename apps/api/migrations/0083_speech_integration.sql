
alter table integration_settings drop constraint integration_settings_provider_check;
alter table integration_settings add constraint integration_settings_provider_check
  check (provider in ('heygen', 'synthesia', 'liveavatar', 'deepl', 'bfl', 'openai', 'pexels', 'pixabay', 'speech'));
alter table integration_settings add column endpoint text, add column model text;
