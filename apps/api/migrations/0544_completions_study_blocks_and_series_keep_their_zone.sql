-- deploy: expand (ADR 0535)
alter table training_records add column if not exists customer_time_zone text not null default 'Europe/Paris';
alter table pro_study_blocks add column if not exists customer_time_zone text not null default 'Europe/Paris';
alter table live_series add column if not exists customer_time_zone text not null default 'Europe/Paris';
create or replace function keep_customer_time_zone() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  acc uuid;
  usr uuid;
  r jsonb := to_jsonb(new);
begin
  if (r ->> 'account_id') ~ '^[0-9a-f-]{36}$' then acc := (r ->> 'account_id')::uuid; end if;
  if (r ->> 'user_id') ~ '^[0-9a-f-]{36}$' then usr := (r ->> 'user_id')::uuid;
  elsif (r ->> 'created_by') ~ '^[0-9a-f-]{36}$' then usr := (r ->> 'created_by')::uuid; end if;
  new.customer_time_zone := coalesce(person_time_zone(acc, usr), new.customer_time_zone);
  return new;
end $$;
revoke all on function keep_customer_time_zone() from public;

create trigger pro_study_blocks_customer_time_zone before insert on pro_study_blocks
  for each row execute function keep_customer_time_zone();
create trigger live_series_customer_time_zone before insert on live_series
  for each row execute function keep_customer_time_zone();
create or replace function keep_completion_time_zone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.completed_at is not null and (tg_op = 'INSERT' or new.completed_at is distinct from old.completed_at) then
    new.customer_time_zone := coalesce(person_time_zone(null, new.user_id), new.customer_time_zone);
  end if;
  return new;
end $$;
revoke all on function keep_completion_time_zone() from public;
create trigger training_records_completion_time_zone before insert or update of completed_at on training_records
  for each row execute function keep_completion_time_zone();

comment on column training_records.customer_time_zone is
  'The learner''s zone when the round was completed: the certificate''s date is named there (ADR 0535, W7).';
comment on column pro_study_blocks.customer_time_zone is
  'The zone of the person who planned the block: its weekday and time are wall-clock times there (ADR 0535, W8).';
comment on column live_series.customer_time_zone is 'The zone of the person who made the series (ADR 0535, W8).';
