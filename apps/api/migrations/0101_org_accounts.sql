
create or replace function link_org_account(p_tenant uuid, p_email text, p_name text, p_locale text) returns uuid
language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  if p_email is null or lower(p_email) like '%.invalid' then return null; end if;
  insert into accounts (tenant_id, email, name, locale) values (p_tenant, lower(p_email), coalesce(p_name, ''), p_locale)
  on conflict (tenant_id, email) where tenant_id is not null do nothing
  returning id into a;
  if a is null then select id into a from accounts where tenant_id = p_tenant and email = lower(p_email); end if;
  return a;
end
$$;
revoke all on function link_org_account(uuid, text, text, text) from public;
grant execute on function link_org_account(uuid, text, text, text) to academy_app;
