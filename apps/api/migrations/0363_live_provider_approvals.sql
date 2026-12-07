
create table live_provider_approvals (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid references tenants (id) on delete cascade,
  provider          text not null check (provider in ('openai', 'mistral', 'liveavatar')),
  mode              text not null check (mode in ('live_conversation', 'live_transcription', 'live_tutor', 'presenter')),
  legal_basis       text not null check (length(legal_basis) between 3 and 2000),
  dpa_reference     text not null check (length(dpa_reference) between 3 and 1000),
  transfer_basis    text not null check (transfer_basis in ('eu_only', 'adequacy', 'scc', 'other')),
  transfer_details  text not null check (length(transfer_details) between 3 and 2000),
  data_flows        text not null check (length(data_flows) between 3 and 4000),
  review_on         date,
  recorded_by       uuid,
  recorded_at       timestamptz not null default now(),
  updated_by        uuid,
  updated_at        timestamptz not null default now(),
  check ((provider = 'openai' and mode = 'live_conversation') or (provider = 'mistral' and mode = 'live_transcription')
    or (provider = 'liveavatar' and mode in ('live_tutor', 'presenter')))
);
create unique index live_provider_approvals_pair_idx
  on live_provider_approvals (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), provider, mode);

alter table live_provider_approvals enable row level security;
create policy tenant_isolation on live_provider_approvals
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on live_provider_approvals to academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, update, delete on live_provider_approvals to academy_admin_core;
  end if;
end $$;
