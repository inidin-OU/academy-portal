
create table likeness_consents (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references tenants (id) on delete cascade,
  subject_name       text not null,
  subject_email      text,
  covers             text not null check (covers in ('avatar', 'voice', 'both')),
  scope              text not null,
  given_on           date not null,
  evidence_note      text,
  statement_confirmed boolean not null check (statement_confirmed),
  recorded_by        uuid references users (id) on delete set null,
  recorded_at        timestamptz not null default now(),
  revoked_at         timestamptz,
  revoked_by         uuid references users (id) on delete set null,
  revoke_reason      text,
  check ((revoked_at is null) = (revoke_reason is null))
);
create index likeness_consents_tenant_idx on likeness_consents (tenant_id, recorded_at desc);
create table likeness_consent_items (
  consent_id   uuid not null references likeness_consents (id) on delete cascade,
  tenant_id    uuid not null references tenants (id) on delete cascade,
  provider     text not null check (provider in ('heygen', 'synthesia', 'liveavatar')),
  kind         text not null check (kind in ('avatar', 'voice')),
  external_id  text not null check (length(external_id) between 1 and 200),
  label        text not null default '' check (length(label) <= 200),
  active       boolean not null default true,
  primary key (consent_id, provider, kind, external_id)
);
create unique index likeness_consent_items_active_idx on likeness_consent_items (tenant_id, provider, kind, external_id) where active;
create index likeness_consent_items_lookup_idx on likeness_consent_items (tenant_id, provider, external_id);

alter table likeness_consents enable row level security;
create policy tenant_isolation on likeness_consents
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
alter table likeness_consent_items enable row level security;
create policy tenant_isolation on likeness_consent_items
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert on likeness_consents to academy_app;
grant update (revoked_at, revoked_by, revoke_reason, subject_name, subject_email, scope, evidence_note) on likeness_consents to academy_app;
grant select, insert on likeness_consent_items to academy_app;
grant update (active) on likeness_consent_items to academy_app;
