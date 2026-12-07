
alter table accounts
  add column password_hash text,
  add column password_changed_at timestamptz,
  add column totp_secret bytea,
  add column totp_enabled_at timestamptz,
  add column email_verified_at timestamptz,
  add column last_sign_in_at timestamptz,
  add column last_tenant_id uuid references tenants (id) on delete set null;
alter table users add column joined_at timestamptz;
update users set joined_at = coalesce(last_sign_in_at, case when password_hash is not null then created_at end);
alter table passkeys add column account_id uuid references accounts (id) on delete cascade,
  alter column tenant_id drop not null, alter column user_id drop not null;
alter table recovery_codes add column account_id uuid references accounts (id) on delete cascade,
  alter column tenant_id drop not null, alter column user_id drop not null;
alter table user_identities add column account_id uuid references accounts (id) on delete cascade,
  alter column tenant_id drop not null, alter column user_id drop not null;
create index passkeys_account_idx on passkeys (account_id);
create index recovery_codes_account_idx on recovery_codes (account_id);
create temporary table mailbox_proof on commit drop as
select u.id as user_id, u.account_id, min(e.at) as at
from users u
join lateral (
  select t.used_at as at from auth_tokens t where t.user_id = u.id and t.purpose = 'magic' and t.used_at is not null
  union all
  select a.created_at from audit_log a
  where a.tenant_id = u.tenant_id and a.target = 'user:' || u.id and a.action in ('user.invite_accepted', 'user.password_reset')
  union all
  select i.created_at from user_identities i where i.user_id = u.id and lower(i.email) = u.email
) e on true
where u.account_id is not null
group by u.id, u.account_id;
create temporary table primary_membership on commit drop as
select distinct on (u.account_id) u.account_id, u.id as user_id
from users u
left join mailbox_proof p on p.user_id = u.id
where u.account_id is not null and u.erased_at is null and u.password_hash is not null
  and (p.at is not null
    or (select count(*) from users x where x.account_id = u.account_id and x.erased_at is null and x.password_hash is not null) = 1)
order by u.account_id, (p.at is not null) desc, u.password_changed_at desc nulls last, u.created_at desc;

update accounts a set
  password_hash = u.password_hash,
  password_changed_at = u.password_changed_at,
  totp_secret = u.totp_secret,
  totp_enabled_at = u.totp_enabled_at
from primary_membership pm join users u on u.id = pm.user_id
where a.id = pm.account_id;

update accounts a set email_verified_at = p.at
from (select account_id, min(at) as at from mailbox_proof group by account_id) p
where a.id = p.account_id;

update accounts a set last_sign_in_at = s.at, last_tenant_id = s.tenant_id
from (
  select distinct on (account_id) account_id, last_sign_in_at as at, tenant_id
  from users where account_id is not null and erased_at is null and last_sign_in_at is not null
  order by account_id, last_sign_in_at desc
) s
where a.id = s.account_id;
update recovery_codes r set account_id = pm.account_id
from primary_membership pm join accounts a on a.id = pm.account_id
where r.user_id = pm.user_id and a.totp_enabled_at is not null;
delete from recovery_codes where account_id is null;
update passkeys k set account_id = u.account_id
from users u
where k.user_id = u.id and u.account_id is not null and u.erased_at is null
  and (exists (select 1 from mailbox_proof p where p.user_id = u.id)
    or exists (select 1 from primary_membership pm where pm.user_id = u.id));
delete from passkeys where account_id is null;

update user_identities i set account_id = u.account_id
from users u
where i.user_id = u.id and u.account_id is not null and u.erased_at is null
  and (exists (select 1 from mailbox_proof p where p.user_id = u.id)
    or exists (select 1 from primary_membership pm where pm.user_id = u.id));
delete from user_identities where account_id is null;
delete from user_identities i using user_identities j
where i.account_id = j.account_id and i.provider = j.provider and (j.created_at, j.id) < (i.created_at, i.id);
delete from user_identities i using user_identities j
where i.provider = j.provider and i.subject = j.subject and (j.created_at, j.id) < (i.created_at, i.id);
alter table user_identities drop constraint if exists user_identities_tenant_id_provider_subject_key;
alter table user_identities drop constraint if exists user_identities_user_id_provider_key;
create unique index user_identities_account_provider_idx on user_identities (account_id, provider);
update passkeys set tenant_id = null, user_id = null;
update recovery_codes set tenant_id = null, user_id = null;
update user_identities set tenant_id = null, user_id = null;
create unique index user_identities_provider_subject_idx on user_identities (provider, subject);
create or replace function account_sign_in_summary(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'hasPassword', a.password_hash is not null,
    'twoStepSignInSince', a.totp_enabled_at,
    'connectedAccounts', coalesce((
      select jsonb_agg(jsonb_build_object('provider', i.provider, 'email', i.email, 'createdAt', i.created_at) order by i.provider)
      from user_identities i where i.account_id = a.id), '[]'::jsonb),
    'passkeys', coalesce((
      select jsonb_agg(jsonb_build_object('name', k.name, 'createdAt', k.created_at, 'lastUsedAt', k.last_used_at) order by k.created_at)
      from passkeys k where k.account_id = a.id), '[]'::jsonb)
  )
  from users u join accounts a on a.id = u.account_id
  where u.id = p_user and u.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
$$;
revoke all on function account_sign_in_summary(uuid) from public;
grant execute on function account_sign_in_summary(uuid) to academy_app;
