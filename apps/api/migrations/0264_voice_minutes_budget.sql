alter table premium_settings
  add column voice_minutes_free integer not null default 0 check (voice_minutes_free between 0 and 600),
  add column voice_minutes_pro integer not null default 0 check (voice_minutes_pro between 0 and 600);
alter table tenants
  add column voice_minutes_per_person integer check (voice_minutes_per_person between 0 and 600),
  add column ai_daily_budget_eur numeric(10, 2) check (ai_daily_budget_eur >= 0);
alter table accounts add column dictation_auto_send boolean not null default false;
alter table users add column dictation_auto_send boolean not null default false;
alter table ai_connections drop constraint if exists ai_connections_vendor_check;
alter table ai_connections add constraint ai_connections_vendor_check check (vendor in ('anthropic', 'openai', 'mistral', 'gemini', 'compatible', 'azure'));
alter table ai_models drop constraint if exists ai_models_kind_check;
alter table ai_models add constraint ai_models_kind_check check (kind in ('chat', 'embeddings', 'transcription', 'speech', 'pronunciation', 'voice'));
alter table ai_models drop constraint if exists ai_models_role_check;
alter table ai_models add constraint ai_models_role_check
  check (role in ('reasoning', 'standard', 'fast', 'embeddings', 'transcription', 'speech', 'pronunciation', 'voice'));
comment on column ai_models.input_price is
  'Euros per million tokens (language, embeddings), per minute of audio (transcription, pronunciation, voice), per million characters (speech); null: unknown';
