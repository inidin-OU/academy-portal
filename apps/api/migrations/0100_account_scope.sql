
alter table accounts add column tenant_id uuid references tenants (id) on delete cascade;
alter table accounts drop constraint accounts_email_key;
create unique index accounts_platform_email_idx on accounts (email) where tenant_id is null;
create unique index accounts_tenant_email_idx on accounts (tenant_id, email) where tenant_id is not null;
create or replace function link_account(p_email text, p_name text, p_locale text) returns uuid
language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  if p_email is null or lower(p_email) like '%.invalid' then return null; end if;
  insert into accounts (email, name, locale) values (lower(p_email), coalesce(p_name, ''), p_locale)
  on conflict (email) where tenant_id is null do nothing
  returning id into a;
  if a is null then select id into a from accounts where email = lower(p_email) and tenant_id is null; end if;
  return a;
end
$$;
revoke all on function link_account(text, text, text) from public;
grant execute on function link_account(text, text, text) to academy_app;

create or replace function link_unlinked_accounts() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into accounts (email, name, locale)
  select distinct on (u.email) u.email, u.name, u.locale
  from users u
  where u.account_id is null and u.erased_at is null and u.email not like '%.invalid'
  order by u.email, u.last_sign_in_at desc nulls last, u.created_at desc
  on conflict (email) where tenant_id is null do nothing;
  update users u set account_id = a.id
  from accounts a
  where u.account_id is null and u.erased_at is null and a.email = u.email and a.tenant_id is null;
  get diagnostics n = row_count;
  return n;
end
$$;
revoke all on function link_unlinked_accounts() from public;
create or replace function users_account_scope() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.account_id is null or new.erased_at is not null then return null; end if;
  if exists (select 1 from accounts a where a.id = new.account_id and a.tenant_id is not null and a.tenant_id <> new.tenant_id) then
    raise exception 'an organisation''s account belongs to that organisation alone' using errcode = 'AC002';
  end if;
  return null;
end
$$;
create constraint trigger users_account_scope after insert or update of account_id, tenant_id on users
  deferrable initially deferred
  for each row execute function users_account_scope();

create or replace function accounts_scope() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tenant_id is null then return null; end if;
  if exists (select 1 from users u where u.account_id = new.id and u.erased_at is null and u.tenant_id <> new.tenant_id) then
    raise exception 'an organisation''s account belongs to that organisation alone' using errcode = 'AC002';
  end if;
  if exists (select 1 from platform_admins p where p.account_id = new.id) then
    raise exception 'platform administrators have a platform account' using errcode = 'AC002';
  end if;
  return null;
end
$$;
create constraint trigger accounts_scope after insert or update of tenant_id on accounts
  deferrable initially deferred
  for each row execute function accounts_scope();
create or replace function platform_admins_scope() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from accounts a where a.id = new.account_id and a.tenant_id is not null) then
    raise exception 'platform administrators have a platform account' using errcode = 'AC002';
  end if;
  return new;
end
$$;
create trigger platform_admins_scope before insert or update on platform_admins
  for each row execute function platform_admins_scope();
