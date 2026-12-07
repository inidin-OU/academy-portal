
alter table integration_settings drop constraint integration_settings_provider_check;
alter table integration_settings add constraint integration_settings_provider_check
  check (provider in ('heygen', 'synthesia', 'liveavatar', 'deepl', 'bfl', 'openai', 'pexels', 'pixabay', 'speech', 'embeddings', 'llm'));
alter table integration_settings add column vendor text
  check (vendor in ('anthropic', 'openai', 'mistral', 'gemini', 'compatible'));
