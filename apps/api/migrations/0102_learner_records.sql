
create or replace function users_learner_records() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.account_id is null or new.erased_at is not null then return null; end if;
  if not exists (select 1 from platform_settings where key = 'accountsSplitAt') then return null; end if;
  if exists (select 1 from accounts a where a.id = new.account_id and a.tenant_id is null)
     and not (new.external and new.roles <@ array['student', 'mentee']::text[]) then
    raise exception 'a platform account only learns in organisations' using errcode = 'AC002';
  end if;
  return null;
end
$$;
create constraint trigger users_learner_records after insert or update of account_id, roles, external on users
  deferrable initially deferred
  for each row execute function users_learner_records();
