alter table person_consents drop constraint person_consents_kind_check;
alter table person_consents add constraint person_consents_kind_check
  check (kind in ('keep_recordings', 'photo_public', 'trainer_listing', 'organisation_offers', 'course_recommendations'));
alter table person_consents add column withdrawn_via text
  check (withdrawn_via in ('person', 'replaced', 'unproven', 'unsubscribe_link', 'erasure'));
alter table person_consents add constraint person_consents_withdrawn_via_ended_check check (withdrawn_via is null or withdrawn_at is not null);
grant update (withdrawn_at, withdrawn_via) on person_consents to academy_app;
create table avatar_rekeys (
  user_id    uuid primary key references users (id) on delete cascade,
  queued_at  timestamptz not null default now()
);
grant select, delete on avatar_rekeys to academy_app;

-- <suspend-unproven> (test/person-rights-k1.test.ts runs this block again on its own rows)
update person_consents set withdrawn_at = now(), withdrawn_via = 'unproven'
  where text_version = 'unrecorded' and withdrawn_at is null;
insert into avatar_rekeys (user_id)
  select u.id from users u where u.avatar_public and u.avatar_key is not null
    and not exists (select 1 from person_consents c where c.user_id = u.id and c.kind = 'photo_public' and c.withdrawn_at is null)
  on conflict do nothing;
update users u set avatar_public = false where u.avatar_public
  and not exists (select 1 from person_consents c where c.user_id = u.id and c.kind = 'photo_public' and c.withdrawn_at is null);
update trainer_profiles t set listed = false, updated_at = now() where t.listed
  and not exists (select 1 from person_consents c where c.user_id = t.user_id and c.kind = 'trainer_listing' and c.withdrawn_at is null);
update users u set contact_consent_at = null where u.contact_consent_at is not null
  and not exists (select 1 from person_consents c where c.user_id = u.id and c.kind = 'organisation_offers' and c.withdrawn_at is null);
update users u set keep_speaking_recordings = false where u.keep_speaking_recordings
  and not exists (select 1 from person_consents c where c.user_id = u.id and c.kind = 'keep_recordings' and c.withdrawn_at is null);
-- </suspend-unproven>
alter table companion_settings alter column notify_email set default false;
update companion_settings set notify_email = false where notify_email;
alter table person_rights add column restriction_purposes text[]
  check (restriction_purposes <@ array['ai', 'evaluation', 'reminders', 'coursework', 'communications']::text[]);
update person_rights set restriction_purposes = array['ai', 'evaluation', 'reminders', 'coursework', 'communications']
  where restricted_at is not null;
alter table person_rights add constraint person_rights_purposes_check
  check ((restricted_at is null) = (restriction_purposes is null) and (restriction_purposes is null or cardinality(restriction_purposes) > 0));
create table person_restriction_exceptions (
  id                  uuid primary key default gen_random_uuid(),
  account_id          uuid not null references accounts (id) on delete cascade,
  tenant_id           uuid references tenants (id) on delete cascade,
  restriction_since   timestamptz not null,
  purpose             text not null check (purpose in ('ai', 'evaluation', 'reminders', 'coursework', 'communications')),
  basis               text not null check (basis in ('consent', 'legal_claims', 'protection_of_others', 'public_interest')),
  reason              text not null check (char_length(reason) between 10 and 2000),
  decided_by_user     uuid references users (id) on delete set null,
  decided_by_operator text,
  created_at          timestamptz not null default now(),
  ended_at            timestamptz,
  ended_by_user       uuid references users (id) on delete set null,
  ended_by_operator   text
);
create unique index person_restriction_exceptions_open_idx on person_restriction_exceptions
  (account_id, coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), restriction_since, purpose) where ended_at is null;
create index person_restriction_exceptions_account_idx on person_restriction_exceptions (account_id, created_at desc);
create table person_restriction_lifts (
  id                    uuid primary key default gen_random_uuid(),
  account_id            uuid not null references accounts (id) on delete cascade,
  tenant_id             uuid references tenants (id) on delete cascade,
  restriction_since     timestamptz not null,
  reason                text not null check (char_length(reason) between 10 and 2000),
  announced_at          timestamptz not null default now(),
  effective_at          timestamptz not null,
  decided_by_user       uuid references users (id) on delete set null,
  decided_by_operator   text,
  cancelled_at          timestamptz,
  cancelled_by_user     uuid references users (id) on delete set null,
  cancelled_by_operator text,
  check (effective_at > announced_at)
);
create unique index person_restriction_lifts_open_idx on person_restriction_lifts
  (account_id, coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), restriction_since) where cancelled_at is null;
create index person_restriction_lifts_account_idx on person_restriction_lifts (account_id, announced_at desc);

grant select, insert, update on person_restriction_exceptions to academy_app;
grant select, insert, update on person_restriction_lifts to academy_app;
alter table person_rights_events drop constraint person_rights_events_kind_check;
alter table person_rights_events add constraint person_rights_events_kind_check check (kind in (
  'restricted', 'restriction_lifted', 'profiling_objected', 'profiling_resumed',
  'restriction_changed', 'exception_granted', 'exception_ended', 'lift_announced', 'lift_cancelled'));
alter table person_rights_events add column purposes text[];
alter table person_rights_events add column tenant_id uuid references tenants (id) on delete set null;
alter table person_rights_events add column by_platform boolean not null default false;
create function restriction_purposes_in(p_account uuid, p_tenant uuid) returns text[] language sql stable as $$
  select coalesce((
    select array(
      select x from unnest(r.restriction_purposes) x
      where not exists (
        select 1 from person_restriction_exceptions e
        where e.account_id = r.account_id and e.tenant_id is not distinct from p_tenant
          and e.restriction_since = r.restricted_at and e.purpose = x and e.ended_at is null))
    from person_rights r
    where r.account_id = p_account and r.restricted_at is not null
      and not exists (
        select 1 from person_restriction_lifts l
        where l.account_id = r.account_id and l.tenant_id is not distinct from p_tenant
          and l.restriction_since = r.restricted_at and l.cancelled_at is null and l.effective_at <= now())
  ), '{}'::text[])
$$;
create function person_restricted_purposes(p_user uuid) returns text[] language sql stable as $$
  select coalesce((select restriction_purposes_in(u.account_id, u.tenant_id) from users u where u.id = p_user and u.account_id is not null), '{}'::text[])
$$;
create function person_restricts(p_user uuid, p_purpose text) returns boolean language sql stable as $$
  select p_purpose = any(person_restricted_purposes(p_user))
$$;
create or replace function person_restricted(p_user uuid) returns boolean language sql stable as $$
  select cardinality(person_restricted_purposes(p_user)) > 0
$$;
create or replace function person_profiling_off(p_user uuid) returns boolean language sql stable as $$
  select exists (select 1 from users u join person_rights r on r.account_id = u.account_id where u.id = p_user and r.profiling_objected_at is not null)
    or person_restricts(p_user, 'evaluation')
$$;
grant execute on function restriction_purposes_in(uuid, uuid) to academy_app;
grant execute on function person_restricted_purposes(uuid) to academy_app;
grant execute on function person_restricts(uuid, text) to academy_app;
