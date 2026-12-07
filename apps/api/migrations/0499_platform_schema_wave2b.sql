-- deploy: expand (the operator's tables, wave 2b: the console's schema `platform`; ADR 0463)
create or replace function platform_voucher_use_check(voucher uuid, for_tenant uuid, for_account uuid) returns void
  language plpgsql
  set search_path = pg_catalog, public, platform
as $$
declare
  cap int;
  used int;
  mine int;
begin
  perform pg_advisory_xact_lock(hashtext('platform-voucher:' || voucher::text));
  select max_redemptions into cap from platform_vouchers where id = voucher;
  select count(*),
         count(*) filter (where case when for_tenant is not null then r.tenant_id = for_tenant else r.account_id = for_account end)
    into used, mine
  from platform_voucher_redemptions r
  where r.voucher_id = voucher and (r.way = 'later' or case r.kind
    when 'premium' then exists (select 1 from premium_subscriptions t where t.id = r.target_id and (t.status not in ('pending', 'expired') or t.created_at > now() - interval '1 hour'))
    when 'organisation_plan' then exists (select 1 from organisation_subscriptions t where t.id = r.target_id and (t.status not in ('pending', 'expired') or t.created_at > now() - interval '1 hour'))
    when 'course_request' then exists (select 1 from course_orders t where t.id = r.target_id and (t.status not in ('pending', 'expired', 'failed') or t.created_at > now() - interval '1 hour'))
    when 'points' then true
  end);
  if mine > 0 then raise exception 'voucher_redeemed' using errcode = 'AC005'; end if;
  if cap is not null and used >= cap then raise exception 'voucher_used_up' using errcode = 'AC005'; end if;
end $$;

do $$
declare
  tables text[] := array['platform_vouchers', 'platform_voucher_redemptions', 'restore_checks', 'server_alerts'];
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
  if cardinality(copies) > 0 then
    select bool_and(applied_at = now()) into fresh from schema_migrations;
    if not coalesce(fresh, false) then
      raise exception 'both the portal''s schema and the console''s schema platform have % of the operator''s tables: nothing is dropped (ADR 0463; look at both)', cardinality(copies);
    end if;
    foreach t in array tables loop
      continue when not coalesce(to_regclass('public.' || t) = any (copies), false);
      execute format('select (select count(*) from public.%I) - (select count(*) from platform.%I)', t, t) into extra;
      if extra > 0 then
        raise exception 'the portal''s own copy of % has % rows more than the console''s table in platform: nothing is dropped (ADR 0463; update the console to its migration 0021 first, or look at both)', t, extra;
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
  end if;
end $$;
do $$
declare
  note text := coalesce(obj_description('public.schema_migrations'::regclass, 'pg_class'), '');
begin
  if note !~ 'platform-schema-2b' then
    execute format('comment on table schema_migrations is %L', trim(note || ' platform-schema-2b'));
  end if;
end $$;
