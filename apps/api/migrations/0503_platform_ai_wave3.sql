-- deploy: expand (the platform's AI and knowledge providers are the console's: its schema `platform`, wave 3; ADR 0467)
alter table account_voices drop constraint if exists account_voices_connection_id_fkey;
alter table ai_usage drop constraint if exists ai_usage_connection_id_fkey;
alter table ai_usage drop constraint if exists ai_usage_model_id_fkey;

do $$
declare
  note text := coalesce(obj_description('public.schema_migrations'::regclass, 'pg_class'), '');
begin
  if note !~ 'platform-schema-3' then
    execute format('comment on table public.schema_migrations is %L', trim(note || ' platform-schema-3'));
  end if;
end $$;
