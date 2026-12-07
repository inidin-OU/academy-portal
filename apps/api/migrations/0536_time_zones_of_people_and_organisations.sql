-- deploy: expand (ADR 0535)
alter table accounts add column if not exists time_zone text;
alter table accounts add column if not exists detected_time_zone text;
alter table tenants add column if not exists time_zone text not null default 'Europe/Paris';
grant update (time_zone) on tenants to academy_app;

comment on column accounts.time_zone is 'The zone the person chose, an IANA name; null: automatic (ADR 0535).';
comment on column accounts.detected_time_zone is 'The zone the person''s device last reported; only the last is kept (ADR 0535).';
comment on column tenants.time_zone is 'The organisation''s zone as a customer: its plan month and deadlines (ADR 0535).';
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
      from passkeys k where k.account_id = a.id), '[]'::jsonb),
    'timeZone', a.time_zone,
    'detectedTimeZone', a.detected_time_zone
  )
  from users u join accounts a on a.id = u.account_id
  where u.id = p_user and u.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
$$;
revoke all on function account_sign_in_summary(uuid) from public;
grant execute on function account_sign_in_summary(uuid) to academy_app;
