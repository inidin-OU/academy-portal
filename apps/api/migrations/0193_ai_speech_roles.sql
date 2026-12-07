
alter table ai_models drop constraint if exists ai_models_kind_check;
alter table ai_models add constraint ai_models_kind_check check (kind in ('chat', 'embeddings', 'transcription', 'speech'));
alter table ai_models drop constraint if exists ai_models_role_check;
alter table ai_models add constraint ai_models_role_check
  check (role in ('reasoning', 'standard', 'fast', 'embeddings', 'transcription', 'speech'));
alter table ai_models add column voice text check (voice is null or length(voice) between 1 and 200);
comment on column ai_models.input_price is
  'Euros per million tokens (language, embeddings), per minute of audio (transcription), per million characters (speech); null: unknown';
insert into ai_connections (tenant_id, name, vendor, api_key, key_hint, endpoint, account_name, checked_at, updated_by, created_at, updated_at)
select i.tenant_id,
  case
    when i.endpoint is null or i.endpoint ~* '^https://api\.openai\.com' then 'OpenAI (speech recognition)'
    when i.endpoint ~* '^https://api\.mistral\.ai' then 'Mistral AI (speech recognition)'
    else coalesce(substring(i.endpoint from '^https?://([^/:]+)'), 'Own server') || ' (speech recognition)' end,
  case
    when i.endpoint is null or i.endpoint ~* '^https://api\.openai\.com' then 'openai'
    when i.endpoint ~* '^https://api\.mistral\.ai' then 'mistral'
    else 'compatible' end,
  nullif(i.api_key, ''), nullif(i.key_hint, ''),
  case when i.endpoint is null or i.endpoint ~* '^https://api\.(openai\.com|mistral\.ai)/?(v1/?)?$' then null else i.endpoint end,
  i.account_name, i.updated_at, i.updated_by, i.updated_at, i.updated_at
from integration_settings i where i.provider = 'speech';

insert into ai_models (connection_id, tenant_id, kind, role, model)
select c.id, c.tenant_id, 'transcription', 'transcription', coalesce(i.model, 'whisper-1')
from ai_connections c join integration_settings i on i.tenant_id = c.tenant_id and i.provider = 'speech'
where c.name like '% (speech recognition)';

insert into ai_task_routes (tenant_id, purpose, position, connection_id)
select m.tenant_id, 'transcription.media', 0, m.connection_id from ai_models m where m.role = 'transcription';

insert into ai_scope_settings (tenant_id, enabled, updated_at)
select distinct c.tenant_id, true, now() from ai_connections c
where c.tenant_id is not null and not exists (select 1 from ai_scope_settings s where s.tenant_id = c.tenant_id);

delete from integration_settings where provider = 'speech';
