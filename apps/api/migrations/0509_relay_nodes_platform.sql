-- deploy: expand (the live relay's nodes in the console's schema `platform`; ADR 0477, the console's ADR 0010)
do $$
declare
  fresh boolean;
  extra bigint;
begin
  if to_regclass('public.relay_nodes') is not null and to_regclass('platform.relay_nodes') is not null then
    select bool_and(applied_at = now()) into fresh from schema_migrations;
    if not coalesce(fresh, false) then
      raise exception 'both the portal''s schema and the console''s schema platform have relay_nodes: nothing is dropped (ADR 0477; look at both)';
    end if;
    select count(*) into extra from public.relay_nodes;
    if extra > 0 then
      raise exception 'the portal''s own copy of relay_nodes has % rows: nothing is dropped (ADR 0477; look at both)', extra;
    end if;
    drop table public.relay_nodes cascade;
  end if;
end $$;
do $$
declare
  note text := coalesce(obj_description('public.schema_migrations'::regclass, 'pg_class'), '');
begin
  if note !~ 'relay-nodes-platform' then
    execute format('comment on table schema_migrations is %L', trim(note || ' relay-nodes-platform'));
  end if;
end $$;
