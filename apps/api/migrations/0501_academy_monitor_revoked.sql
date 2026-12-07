-- deploy: contract (the role academy_monitor and its rights go: nothing connects as it any more)
do $$
declare
  mon oid := (select oid from pg_roles where rolname = 'academy_monitor');
  r record;
  owned bigint;
begin
  if mon is null then return; end if;
  for r in
    select c.oid::regclass::text as rel, case c.relkind when 'S' then 'sequence' else 'table' end as kind
    from pg_class c, aclexplode(c.relacl) a
    where a.grantee = mon and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'S')
  loop
    begin
      execute format('revoke all on %s %s from academy_monitor', r.kind, r.rel);
    exception when insufficient_privilege then
      raise notice 'academy_monitor keeps its rights on % (not this role''s to revoke)', r.rel;
    end;
  end loop;
  for r in
    select p.oid::regprocedure::text as fn from pg_proc p, aclexplode(p.proacl) a
    where a.grantee = mon and p.pronamespace = 'public'::regnamespace
  loop
    begin
      execute format('revoke all on function %s from academy_monitor', r.fn);
    exception when insufficient_privilege then
      raise notice 'academy_monitor keeps its rights on function % (not this role''s to revoke)', r.fn;
    end;
  end loop;
  begin
    revoke all on schema public from academy_monitor;
  exception when insufficient_privilege then
    raise notice 'academy_monitor keeps its right on the schema public (not this role''s to revoke)';
  end;
  select (select count(*) from pg_class where relowner = mon) + (select count(*) from pg_proc where proowner = mon)
    into owned;
  if owned > 0 then
    raise notice 'academy_monitor owns % objects: the role stays', owned;
    return;
  end if;
  begin
    execute 'drop role academy_monitor';
    raise notice 'the role academy_monitor is dropped';
  exception when others then
    raise notice 'the role academy_monitor stays (%): its rights here are revoked; the database''s admin drops it with: drop owned by academy_monitor; drop role academy_monitor;', sqlerrm;
  end;
end $$;
