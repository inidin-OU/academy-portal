-- deploy: expand (ADR 0535)
create or replace function keep_customer_time_zone() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  acc uuid;
  usr uuid;
  r jsonb := to_jsonb(new);
begin
  if (r ->> 'account_id') ~ '^[0-9a-f-]{36}$' then acc := (r ->> 'account_id')::uuid; end if;
  if (r ->> 'user_id') ~ '^[0-9a-f-]{36}$' then usr := (r ->> 'user_id')::uuid;
  elsif (r ->> 'created_by') ~ '^[0-9a-f-]{36}$' then usr := (r ->> 'created_by')::uuid; end if;
  new.customer_time_zone := coalesce(
    person_time_zone(acc, usr),
    nullif(current_setting('academy.platform_time_zone', true), ''),
    new.customer_time_zone
  );
  return new;
end $$;
revoke all on function keep_customer_time_zone() from public;

create or replace function keep_completion_time_zone() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.completed_at is not null and (tg_op = 'INSERT' or new.completed_at is distinct from old.completed_at) then
    new.customer_time_zone := coalesce(
      person_time_zone(null, new.user_id),
      nullif(current_setting('academy.platform_time_zone', true), ''),
      new.customer_time_zone
    );
  end if;
  return new;
end $$;
revoke all on function keep_completion_time_zone() from public;
