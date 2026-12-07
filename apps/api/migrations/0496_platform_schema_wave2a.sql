-- deploy: expand (the operator's tables, wave 2a: the console's schema `platform`; ADR 0459)
do $$
declare
  tables text[] := array['platform_stripe', 'platform_stripe_state', 'platform_mollie', 'platform_mangopay', 'platform_adyen',
    'platform_viva', 'platform_marketplace', 'marketplace_tax_rates', 'platform_deepl', 'platform_slack', 'platform_mascot',
    'platform_mascot_files', 'platform_proxies', 'platform_proxy_settings', 'platform_proxy_uses', 'platform_retention_plan',
    'platform_retention_runs', 'platform_content_credentials_samples', 'companion_models', 'companion_catalog_keys',
    'companion_catalog_state', 'companion_policy_profiles', 'companion_model_cleanup', 'commons_trust_list', 'commons_api_sources',
    'search_connections', 'course_features', 'search_usage'];
  copies oid[];
  fresh boolean;
  t text;
  extra bigint;
  v record;
  views text[][] := '{}';
  i int;
begin
  select coalesce(array_agg(to_regclass('public.' || x)), '{}') into copies from unnest(tables) x
  where to_regclass('public.' || x) is not null and to_regclass('platform.' || x) is not null;
  if cardinality(copies) = 0 then return; end if;
  select bool_and(applied_at = now()) into fresh from schema_migrations;
  if not coalesce(fresh, false) then
    raise exception 'both the portal''s schema and the console''s schema platform have % of the operator''s tables: nothing is dropped (ADR 0459; look at both)', cardinality(copies);
  end if;
  foreach t in array tables loop
    continue when not coalesce(to_regclass('public.' || t) = any (copies), false);
    execute format('select (select count(*) from public.%I) - (select count(*) from platform.%I)', t, t) into extra;
    if extra > 0 then
      raise exception 'the portal''s own copy of % has % rows more than the console''s table in platform: nothing is dropped (ADR 0459; update the console to its migration 0017 first, or look at both)', t, extra;
    end if;
  end loop;
  for v in
    select distinct c.oid::regclass::text as name, pg_get_viewdef(c.oid) as def
    from pg_depend d join pg_rewrite r on r.oid = d.objid join pg_class c on c.oid = r.ev_class
    where d.classid = 'pg_rewrite'::regclass and d.refobjid = any (copies) and c.oid <> d.refobjid and c.relkind = 'v'
  loop
    views := views || array[[v.name, v.def]];
  end loop;
  for i in 1 .. cardinality(copies) loop
    execute format('drop table %s cascade', copies[i]::regclass);
  end loop;
  for i in 1 .. coalesce(array_length(views, 1), 0) loop
    execute format('create view %s as %s', views[i][1], views[i][2]);
  end loop;
end $$;
comment on table schema_migrations is 'academy-portal platform-schema platform-schema-2a';
