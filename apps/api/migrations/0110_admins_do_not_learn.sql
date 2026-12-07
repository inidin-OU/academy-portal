
create or replace function users_learner_records() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.account_id is null or new.erased_at is not null then return null; end if;
  if new.external and (tg_op = 'INSERT' or new.account_id is distinct from old.account_id or not old.external)
     and exists (select 1 from platform_admins p where p.account_id = new.account_id) then
    raise exception 'the platform team does not learn with its platform account' using errcode = 'AC002';
  end if;
  if not exists (select 1 from platform_settings where key = 'accountsSplitAt') then return null; end if;
  if exists (select 1 from accounts a where a.id = new.account_id and a.tenant_id is null)
     and not (new.external and new.roles <@ array['student', 'mentee']::text[]) then
    raise exception 'a platform account only learns in organisations' using errcode = 'AC002';
  end if;
  return null;
end
$$;
