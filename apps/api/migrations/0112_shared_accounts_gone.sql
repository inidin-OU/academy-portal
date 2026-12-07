
create or replace function users_learner_records() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.account_id is null or new.erased_at is not null then return null; end if;
  if new.external and (tg_op = 'INSERT' or new.account_id is distinct from old.account_id or not old.external)
     and exists (select 1 from platform_admins p where p.account_id = new.account_id) then
    raise exception 'the platform team does not learn with its platform account' using errcode = 'AC002';
  end if;
  if exists (select 1 from accounts a where a.id = new.account_id and a.tenant_id is null)
     and not (new.external and new.roles <@ array['student', 'mentee']::text[]) then
    raise exception 'a platform account only learns in organisations' using errcode = 'AC002';
  end if;
  return null;
end
$$;

delete from platform_settings where key = 'accountsSplitAt';
create or replace function link_unlinked_accounts() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer; m integer;
begin
  update users u set account_id = link_org_account(u.tenant_id, u.email, u.name, u.locale)
  where u.account_id is null and u.erased_at is null and not u.external and u.email not like '%.invalid';
  get diagnostics n = row_count;
  insert into accounts (email, name, locale)
  select distinct on (u.email) u.email, u.name, u.locale
  from users u
  where u.account_id is null and u.erased_at is null and u.external and u.email not like '%.invalid'
  order by u.email, u.last_sign_in_at desc nulls last, u.created_at desc
  on conflict (email) where tenant_id is null do nothing;
  update users u set account_id = a.id
  from accounts a
  where u.account_id is null and u.erased_at is null and u.external and a.email = u.email and a.tenant_id is null;
  get diagnostics m = row_count;
  return n + m;
end
$$;
revoke all on function link_unlinked_accounts() from public;
