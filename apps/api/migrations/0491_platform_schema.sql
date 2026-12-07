-- deploy: expand (the operator's tables are the admin console's; ADR 0449)
do $$
declare
  tables text[] := array['pricing_plans', 'pricing_costs', 'premium_settings', 'platform_settings', 'platform_operator', 'platform_legal_texts',
    'legal_documents', 'legal_document_texts', 'platform_providers', 'platform_mail_relay', 'platform_content_credentials_settings',
    'beta_codes', 'maintenance_windows', 'maintenance_notices', 'maintenance_backups', 'portal_deploys', 'platform_jobs',
    'platform_audit_log', 'lab_nodes', 'lab_node_joins'];
  copies oid[];
  fresh boolean;
  v record;
  views text[][] := '{}';
  i int;
begin
  select coalesce(array_agg(to_regclass('public.' || t)), '{}') into copies from unnest(tables) t
  where to_regclass('public.' || t) is not null and to_regclass('platform.' || t) is not null;
  if cardinality(copies) = 0 then return; end if;
  select bool_and(applied_at = now()) into fresh from schema_migrations;
  if not coalesce(fresh, false) then
    raise exception 'both the portal''s schema and the console''s schema platform have % of the operator''s tables: nothing is dropped (ADR 0449; look at both)', cardinality(copies);
  end if;
  if to_regclass('public.platform_settings') = any (copies) then
    insert into platform.platform_settings (key, value, updated_by, updated_at)
    select key, value, updated_by, updated_at from public.platform_settings on conflict (key) do nothing;
  end if;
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
comment on table schema_migrations is 'academy-portal platform-schema';
