alter table organisation_profiles add column processing_details jsonb check (processing_details is null or jsonb_typeof(processing_details) = 'object');

create table processing_agreements (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  version      text not null,
  accepted_at  timestamptz not null default now(),
  accepted_by  uuid references users (id) on delete set null,
  signer       text not null,
  controller   jsonb not null,
  processor    jsonb not null,
  details      jsonb not null,
  sections     jsonb not null,
  text_sha256  text not null,
  unique (tenant_id, version)
);
create index processing_agreements_tenant_idx on processing_agreements (tenant_id, accepted_at desc);

alter table processing_agreements enable row level security;
create policy tenant_isolation on processing_agreements
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert on processing_agreements to academy_app;
