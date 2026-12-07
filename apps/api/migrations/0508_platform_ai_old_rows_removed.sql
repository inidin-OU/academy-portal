-- deploy: contract (the platform's old rows of nine mixed tables go: their copies are the console's tables in `platform`; ADR 0467)
-- backup before: ai_connections ai_models ai_scope_settings ai_task_routes ai_task_efforts ai_cost_estimates knowledge_providers knowledge_provider_calls live_provider_approvals
do $$
declare
  tables text[] := array['knowledge_provider_calls', 'ai_task_routes', 'ai_models', 'ai_task_efforts', 'ai_scope_settings',
    'ai_cost_estimates', 'live_provider_approvals', 'knowledge_providers', 'ai_connections'];
  t text;
  has_id boolean;
  old_n bigint;
  there_n bigint;
  missing bigint;
  org_n bigint;
  org_now bigint;
  left_n bigint;
  gone bigint := 0;
  platform_before jsonb := '{}';
  org_before jsonb := '{}';
  fresh boolean := false;
begin
  if to_regclass('public.schema_migrations') is not null then
    execute 'select coalesce(bool_and(applied_at = now()), false) from public.schema_migrations' into fresh;
  end if;
  if exists (select from pg_constraint where conname in ('account_voices_connection_id_fkey', 'ai_usage_connection_id_fkey', 'ai_usage_model_id_fkey')) then
    raise exception 'a foreign key to ai_connections or ai_models that migration 0503 drops is still there: nothing is deleted';
  end if;
  foreach t in array tables loop
    execute format('select count(*) from public.%I where tenant_id is null', t) into old_n;
    execute format('select count(*) from public.%I where tenant_id is not null', t) into org_n;
    if old_n > 0 and not fresh then
      if to_regclass('platform.' || t) is null then
        raise notice 'platform.% is not there (the console''s migration 0022 has not run): the platform''s old rows stay; the console''s install.sh --db-setup removes them after its copy', t;
        return;
      end if;
      has_id := exists (select from pg_attribute where attrelid = to_regclass('public.' || t) and attname = 'id' and attnum > 0 and not attisdropped);
      execute format('select count(*) from platform.%I', t) into there_n;
      if has_id then
        execute format('select count(*) from public.%I o where o.tenant_id is null and not exists (select from platform.%I p where p.id = o.id)', t, t) into missing;
      else
        missing := greatest(old_n - there_n, 0);
      end if;
      if missing > 0 then
        raise notice 'public.% has % platform rows that platform.% does not have yet: nothing is deleted here; the console''s install.sh --db-setup copies them and then removes the old ones', t, missing, t;
        return;
      end if;
    end if;
    platform_before := platform_before || jsonb_build_object(t, old_n);
    org_before := org_before || jsonb_build_object(t, org_n);
    gone := gone + old_n;
  end loop;
  raise notice 'the platform''s old rows, before: %', platform_before;
  foreach t in array tables loop
    execute format('delete from public.%I where tenant_id is null', t);
  end loop;
  foreach t in array tables loop
    execute format('select count(*) from public.%I where tenant_id is null', t) into left_n;
    execute format('select count(*) from public.%I where tenant_id is not null', t) into org_now;
    if left_n <> 0 then raise exception 'public.% still has % platform rows after the delete', t, left_n; end if;
    if org_now <> (org_before ->> t)::bigint then
      raise exception 'public.% had % organisation rows and has % after the delete: nothing is deleted', t, org_before ->> t, org_now;
    end if;
  end loop;
  raise notice 'the platform''s old rows of nine tables removed (% rows; the copy is the console''s, the backup before this update has them); the organisations'' rows: %', gone, org_before;
end $$;
