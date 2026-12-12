-- deploy: expand (a new nullable column: the code before this release never reads it)
do $$ begin
  if to_regclass('public.lab_nodes') is not null then
    alter table public.lab_nodes add column if not exists wg_psk_sealed bytea;
  elsif to_regclass('platform.lab_nodes') is not null and not exists (select from pg_attribute
      where attrelid = 'platform.lab_nodes'::regclass and attname = 'wg_psk_sealed' and attnum > 0 and not attisdropped) then
    raise exception 'platform.lab_nodes has no column wg_psk_sealed yet: update the admin console first (its deploy/update.sh), then this deploy again';
  end if;
end $$;
