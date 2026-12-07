alter table hr_connections add column revision integer not null default 1;
alter table hr_connections add column failure_alerted_at timestamptz;
alter table hr_runs add column config_revision integer not null default 1;
alter table hr_runs add column preview_fingerprint text;
alter table hr_runs add column error_code text;
alter table hr_runs add column lease_expires_at timestamptz not null default (now() + interval '30 minutes');
create function hr_org_account(p_email text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid := nullif(current_setting('app.tenant_id', true), '')::uuid; a uuid;
begin
  if t is null or not exists (
    select 1 from sso_domains where tenant_id = t and verified_at is not null
      and domain = split_part(lower(p_email), '@', 2)
  ) then raise exception 'HR address domain is not proven' using errcode = '42501'; end if;
  a := link_org_account(t, p_email, p_name, null);
  update accounts set email_verified_at = now() where id = a and tenant_id = t and email_verified_at is null;
  return a;
end $$;
revoke all on function hr_org_account(text, text) from public;
grant execute on function hr_org_account(text, text) to academy_app;
