-- deploy: expand (the ticket system is the admin console's; ADR 0457, the console's ADR 0004)
do $$
declare
  tables text[] := array['support_tickets', 'support_ticket_messages', 'support_ticket_events', 'support_ticket_files',
    'support_ticket_mail_tokens', 'support_canned_replies'];
  copies oid[];
  fresh boolean;
  c record;
  i int;
begin
  for c in
    select con.conname, con.conrelid::regclass as tab from pg_constraint con
    where con.contype = 'f' and con.confrelid = to_regclass('public.support_tickets')
      and con.conrelid not in (select to_regclass('public.' || t) from unnest(tables) t where to_regclass('public.' || t) is not null)
  loop
    execute format('alter table %s drop constraint %I', c.tab, c.conname);
  end loop;
  select coalesce(array_agg(to_regclass('public.' || t)), '{}') into copies from unnest(tables) t
  where to_regclass('public.' || t) is not null and to_regclass('platform.' || t) is not null;
  if cardinality(copies) = 0 then return; end if;
  select bool_and(applied_at = now()) into fresh from schema_migrations;
  if not coalesce(fresh, false) then
    raise exception 'both the portal''s schema and the console''s schema platform have % of the ticket tables: nothing is dropped (ADR 0457; look at both)', cardinality(copies);
  end if;
  for i in 1 .. cardinality(copies) loop
    execute format('drop table %s cascade', copies[i]::regclass);
  end loop;
end $$;
drop function if exists public.console_ticket_number(uuid);
comment on table schema_migrations is 'academy-portal platform-schema tickets-in-console';
