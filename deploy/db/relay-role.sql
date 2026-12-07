do $$ begin
  if exists (select from pg_roles where rolname = '{{role}}') then
    alter role "{{role}}" login nosuperuser nocreaterole nocreatedb noreplication nobypassrls password '{{password}}';
  else
    create role "{{role}}" login nosuperuser nocreaterole nocreatedb noreplication nobypassrls password '{{password}}';
  end if;
end $$;
grant connect on database "{{database}}" to "{{role}}";
grant usage on schema public to "{{role}}";
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_platform_relay') then
    grant academy_platform_relay to "{{role}}";
  end if;
end $$;
