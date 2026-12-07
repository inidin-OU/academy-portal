-- deploy: expand (the ticket system is the admin console's; ADR 0457, the console's ADR 0004)
do $$
declare
  note text := coalesce(obj_description('public.schema_migrations'::regclass, 'pg_class'), '');
begin
  if note !~ 'tickets-in-console' then
    execute format('comment on table public.schema_migrations is %L', trim(note || ' tickets-in-console'));
  end if;
end $$;
