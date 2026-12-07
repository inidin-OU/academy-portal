create table provider_deletions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  provider      text not null check (provider in ('heygen', 'synthesia', 'liveavatar', 'mistral')),
  kind          text not null check (kind in ('video', 'translation', 'dubbing', 'asset', 'avatar', 'voice', 'context')),
  external_id   text not null check (length(external_id) between 1 and 200),
  label         text not null default '' check (length(label) <= 200),
  reason        text not null check (reason in ('video_deleted', 'presentation_deleted', 'live_tutor_off', 'likeness_deleted', 'person_erased', 'organisation_erased')),
  status        text not null default 'queued' check (status in ('queued', 'done', 'failed', 'not_supported')),
  attempts      integer not null default 0,
  run_after     timestamptz not null default now(),
  locked_until  timestamptz,
  error         text check (length(error) <= 500),
  requested_by  uuid references users (id) on delete set null,
  created_at    timestamptz not null default now(),
  finished_at   timestamptz
);
create unique index provider_deletions_once_idx on provider_deletions (tenant_id, provider, kind, external_id);
create index provider_deletions_due_idx on provider_deletions (run_after) where status = 'queued';
create index provider_deletions_tenant_idx on provider_deletions (tenant_id, created_at desc);
alter table provider_deletions enable row level security;
create policy tenant_isolation on provider_deletions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update on provider_deletions to academy_app;
alter table video_assets add column likeness_revoked_at timestamptz;
create index video_assets_likeness_revoked_idx on video_assets (tenant_id) where likeness_revoked_at is not null;
alter table likeness_consent_items drop constraint likeness_consent_items_provider_check;
alter table likeness_consent_items add constraint likeness_consent_items_provider_check
  check (provider in ('heygen', 'synthesia', 'liveavatar', 'mistral', 'library'));
alter table likeness_consent_items add constraint likeness_consent_items_voice_only_check
  check (provider not in ('mistral', 'library') or kind = 'voice');
create table organisation_erasures (
  tenant_id        uuid primary key references tenants (id) on delete cascade,
  basis            text not null check (basis in ('switch', 'termination')),
  source_id        uuid not null,
  export_ends_at   timestamptz not null,
  erase_at         timestamptz not null,
  first_notice_at  timestamptz,
  last_notice_at   timestamptz,
  due_ticket_at    timestamptz,
  created_at       timestamptz not null default now(),
  check (erase_at > export_ends_at)
);
alter table organisation_erasures enable row level security;
create policy tenant_isolation on organisation_erasures
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select on organisation_erasures to academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select on organisation_erasures, provider_deletions to academy_admin_core;
  end if;
end $$;
