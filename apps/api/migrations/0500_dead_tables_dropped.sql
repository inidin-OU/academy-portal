-- deploy: contract (nothing in the code reads these tables; an older version doesn't either)
-- backup before: server_samples server_history host_probe_pins course_lesson_ratings
do $$
declare
  dead text[] := array['server_samples', 'server_history', 'host_probe_pins', 'course_lesson_ratings'];
  t text;
  n bigint;
  total bigint := 0;
  before jsonb := '{}';
begin
  foreach t in array dead loop
    continue when to_regclass('public.' || t) is null;
    execute format('select count(*) from public.%I', t) into n;
    before := before || jsonb_build_object(t, n);
    total := total + n;
  end loop;
  raise notice 'dead tables, rows before the drop: %', before;
  foreach t in array dead loop
    execute format('drop table if exists public.%I', t);
  end loop;
  foreach t in array dead loop
    if to_regclass('public.' || t) is not null then
      raise exception 'public.% is still there after its drop', t;
    end if;
  end loop;
  raise notice 'dead tables dropped (% rows in all, kept in the backup before this update)', total;
end $$;
