-- deploy: expand (new nullable columns and a wider trigger: the code before this release never reads them)
do $$ begin
  if to_regclass('public.lab_nodes') is not null then
    alter table public.lab_nodes
      add column if not exists dispatch_cert_previous text
        check (dispatch_cert_previous is null or (length(dispatch_cert_previous) < 8192 and dispatch_cert_previous like '-----BEGIN CERTIFICATE-----%')),
      add column if not exists dispatch_cert_previous_until timestamptz;

    create or replace function public.lab_nodes_drop_dispatch_cert() returns trigger
      language plpgsql
      set search_path = pg_catalog
    as $f$
    begin
      if new.status = 'removed' then
        new.dispatch_cert := null;
        new.dispatch_cert_previous := null;
        new.dispatch_cert_previous_until := null;
      end if;
      return new;
    end
    $f$;

    drop trigger if exists lab_nodes_drop_dispatch_cert on public.lab_nodes;
    create trigger lab_nodes_drop_dispatch_cert
      before insert or update of status, dispatch_cert, dispatch_cert_previous on public.lab_nodes
      for each row execute function public.lab_nodes_drop_dispatch_cert();
  elsif to_regclass('platform.lab_nodes') is not null and not exists (select from pg_trigger
      where tgrelid = 'platform.lab_nodes'::regclass and tgname = 'lab_nodes_drop_dispatch_cert'
        and pg_get_triggerdef(oid) like '%dispatch_cert_previous%') then
    raise exception 'platform.lab_nodes has no rotation columns and trigger yet: update the admin console first (its deploy/update.sh), then this deploy again';
  end if;
end $$;
