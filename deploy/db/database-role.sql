do $$ begin
  if exists (select from pg_roles where rolname = '{{role}}') then
    alter role "{{role}}" login nosuperuser nocreaterole nocreatedb noreplication bypassrls password '{{password}}';
  else
    create role "{{role}}" login nosuperuser nocreaterole nocreatedb noreplication bypassrls password '{{password}}';
  end if;
  if not exists (select from pg_roles where rolname = 'academy_app') then
    create role academy_app nologin;
  end if;
end $$;
grant academy_app to "{{role}}" with admin option;
grant connect, temporary on database "{{database}}" to "{{role}}";
revoke create on database "{{database}}" from "{{role}}";
grant usage, create on schema public to "{{role}}";
grant usage on schema public to academy_app;
do $$ begin
  if (select count(*) from pg_roles where rolname in ('academy_platform_reader', 'academy_platform_writer')) = 2 then
    grant academy_platform_reader, academy_platform_writer to "{{role}}", academy_app;
  end if;
end $$;
alter role "{{role}}" in database "{{database}}" set search_path = "$user", public, platform;
do $$ begin
  if (select datdba from pg_database where datname = '{{database}}') = (select oid from pg_roles where rolname = '{{role}}') then
    alter database "{{database}}" owner to current_user;
  end if;
  if (select nspowner from pg_namespace where nspname = 'public') = (select oid from pg_roles where rolname = '{{role}}') then
    alter schema public owner to pg_database_owner;
  end if;
end $$;
create extension if not exists btree_gist schema public;
do $$ begin
  if exists (select from pg_available_extensions where name = 'vector') then
    create extension if not exists vector schema public;
  end if;
end $$;
do $$
declare
  old oid := (select oid from pg_roles where rolname = nullif('{{old}}', ''));
  r record;
begin
  if old is null then return; end if;
  for r in
    select c.oid::regclass as name, case c.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'S' then 'sequence' else 'table' end as kind
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relowner = old and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
      and not exists (select from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
      and not (c.relkind = 'S' and exists (select from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.refclassid = 'pg_class'::regclass and d.deptype in ('a', 'i')))
  loop
    execute format('alter %s %s owner to %I', r.kind, r.name, '{{role}}');
  end loop;
  for r in
    select p.oid::regprocedure as name, case p.prokind when 'p' then 'procedure' when 'a' then 'aggregate' else 'function' end as kind
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proowner = old
      and not exists (select from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('alter %s %s owner to %I', r.kind, r.name, '{{role}}');
  end loop;
end $$;
