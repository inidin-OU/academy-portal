
create table accounts (
  id          uuid primary key default gen_random_uuid(),
  email       text not null unique check (email = lower(email)),
  name        text not null default '',
  locale      text check (locale in ('en', 'de', 'fr', 'es', 'it')),
  created_at  timestamptz not null default now()
);

alter table users add column account_id uuid references accounts (id) on delete set null;
create unique index users_account_tenant_idx on users (tenant_id, account_id);
create index users_account_idx on users (account_id);
create or replace function link_account(p_email text, p_name text, p_locale text) returns uuid
language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  if p_email is null or lower(p_email) like '%.invalid' then return null; end if;
  insert into accounts (email, name, locale) values (lower(p_email), coalesce(p_name, ''), p_locale)
  on conflict (email) do nothing
  returning id into a;
  if a is null then select id into a from accounts where email = lower(p_email); end if;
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
  on conflict (email) do nothing;
  update users u set account_id = a.id
  from accounts a
  where u.account_id is null and u.erased_at is null and a.email = u.email;
  get diagnostics n = row_count;
  return n;
end
$$;
revoke all on function link_unlinked_accounts() from public;

select link_unlinked_accounts();
