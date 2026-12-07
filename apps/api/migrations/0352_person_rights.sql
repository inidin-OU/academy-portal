
create table person_rights (
  account_id            uuid primary key references accounts (id) on delete cascade,
  restricted_at         timestamptz,
  restriction_ground    text check (restriction_ground in ('accuracy', 'unlawful', 'legal_claims', 'objection')),
  profiling_objected_at timestamptz,
  updated_at            timestamptz not null default now(),
  check ((restricted_at is null) = (restriction_ground is null))
);
create table person_rights_events (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references accounts (id) on delete cascade,
  kind        text not null check (kind in ('restricted', 'restriction_lifted', 'profiling_objected', 'profiling_resumed')),
  ground      text check (ground in ('accuracy', 'unlawful', 'legal_claims', 'objection')),
  created_at  timestamptz not null default now()
);
create index person_rights_events_account_idx on person_rights_events (account_id, created_at desc);
create table person_rights_notices (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid references accounts (id) on delete set null,
  tenant_id   uuid references tenants (id) on delete cascade,
  user_id     uuid references users (id) on delete set null,
  change      text not null check (change in ('rectified', 'erased', 'restricted', 'restriction_lifted')),
  fields      text[] not null default '{}',
  ticket_id   uuid references support_tickets (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index person_rights_notices_account_idx on person_rights_notices (account_id, created_at desc);
create index person_rights_notices_user_idx on person_rights_notices (user_id, created_at desc);
grant select, insert, update on person_rights to academy_app;
grant select, insert on person_rights_events to academy_app;
grant select, insert on person_rights_notices to academy_app;
create function person_restricted(p_user uuid) returns boolean language sql stable as $$
  select exists (select 1 from users u join person_rights r on r.account_id = u.account_id where u.id = p_user and r.restricted_at is not null)
$$;
create function person_profiling_off(p_user uuid) returns boolean language sql stable as $$
  select exists (select 1 from users u join person_rights r on r.account_id = u.account_id
    where u.id = p_user and (r.restricted_at is not null or r.profiling_objected_at is not null))
$$;
grant execute on function person_restricted(uuid) to academy_app;
grant execute on function person_profiling_off(uuid) to academy_app;
alter table support_tickets drop constraint support_tickets_category_check;
alter table support_tickets add constraint support_tickets_category_check
  check (category in ('question', 'problem', 'access', 'billing', 'content', 'other', 'report', 'server', 'complaint', 'privacy'));
create table person_consents (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  user_id       uuid not null references users (id) on delete cascade,
  kind          text not null check (kind in ('keep_recordings', 'photo_public', 'trainer_listing', 'organisation_offers')),
  text_version  text not null,
  text_hash     text,
  locale        text,
  given_at      timestamptz not null default now(),
  given_via     text not null check (given_via in ('account', 'booking', 'learning', 'migration')),
  withdrawn_at  timestamptz,
  check ((text_version = 'unrecorded') = (text_hash is null))
);
create unique index person_consents_active_idx on person_consents (user_id, kind) where withdrawn_at is null;
create index person_consents_user_idx on person_consents (user_id, given_at desc);
alter table person_consents enable row level security;
create policy tenant_isolation on person_consents
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert on person_consents to academy_app;
grant update (withdrawn_at) on person_consents to academy_app;
insert into person_consents (tenant_id, user_id, kind, text_version, given_at, given_via)
  select tenant_id, id, 'photo_public', 'unrecorded', now(), 'migration' from users where avatar_public and erased_at is null;
insert into person_consents (tenant_id, user_id, kind, text_version, given_at, given_via)
  select t.tenant_id, t.user_id, 'trainer_listing', 'unrecorded', t.updated_at, 'migration'
  from trainer_profiles t join users u on u.id = t.user_id where t.listed and u.erased_at is null;
insert into person_consents (tenant_id, user_id, kind, text_version, given_at, given_via)
  select tenant_id, id, 'organisation_offers', 'unrecorded', contact_consent_at, 'migration' from users where contact_consent_at is not null and erased_at is null;
insert into person_consents (tenant_id, user_id, kind, text_version, given_at, given_via)
  select tenant_id, id, 'keep_recordings', 'unrecorded', keep_speaking_recordings_set_at, 'migration'
  from users where keep_speaking_recordings and keep_speaking_recordings_set_at is not null and erased_at is null;
alter table users alter column keep_speaking_recordings set default false;
update users set keep_speaking_recordings = false where keep_speaking_recordings_set_at is null;
