create table organisation_contract_notices (
  tenant_id     uuid not null references tenants (id) on delete cascade,
  kind          text not null check (kind in ('terms', 'dpa')),
  version       text not null,
  sent_at       timestamptz not null default now(),
  effective_at  timestamptz not null,
  primary key (tenant_id, kind, version)
);
create table organisation_restrictions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  kind          text not null check (kind in ('catalogue_hidden', 'marketplace_suspended', 'termination')),
  facts         text not null check (length(facts) between 10 and 4000),
  rule          text not null check (length(rule) between 3 and 1000),
  effective_at  timestamptz not null default now(),
  imposed_by    text not null check (length(imposed_by) between 3 and 320),
  imposed_at    timestamptz not null default now(),
  lifted_at     timestamptz,
  lifted_by     text,
  lift_note     text check (length(lift_note) <= 2000),
  notified_at   timestamptz,
  lift_notified_at timestamptz
);
create index organisation_restrictions_tenant_idx on organisation_restrictions (tenant_id) where lifted_at is null;
create table organisation_exports (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants (id) on delete cascade,
  requested_by   uuid references users (id) on delete set null,
  requested_at   timestamptz not null default now(),
  status         text not null default 'pending' check (status in ('pending', 'running', 'ready', 'failed')),
  object_key     text,
  bytes          bigint,
  tables         integer,
  files_included integer,
  files_left     integer,
  error          text,
  started_at     timestamptz,
  finished_at    timestamptz,
  expires_at     timestamptz
);
create index organisation_exports_due_idx on organisation_exports (requested_at) where status in ('pending', 'running');
create table organisation_switch_requests (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  requested_by     uuid references users (id) on delete set null,
  requested_at     timestamptz not null default now(),
  switch_at        timestamptz not null,
  transition_until timestamptz not null,
  retrieve_until   timestamptz not null,
  extended         boolean not null default false,
  withdrawn_at     timestamptz,
  erased_at        timestamptz,
  check (switch_at <= requested_at + interval '2 months 1 day'),
  check (transition_until >= switch_at + interval '30 days'),
  check (retrieve_until >= transition_until + interval '30 days')
);
create unique index organisation_switch_requests_open_idx on organisation_switch_requests (tenant_id) where withdrawn_at is null and erased_at is null;

do $$
declare t text;
begin
  foreach t in array array['organisation_contract_notices', 'organisation_restrictions', 'organisation_exports', 'organisation_switch_requests'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
  end loop;
end $$;
grant select, insert on organisation_contract_notices to academy_app;
grant select on organisation_restrictions to academy_app;
grant select, insert, update on organisation_exports to academy_app;
grant select, insert, update on organisation_switch_requests to academy_app;
alter table support_tickets drop constraint support_tickets_category_check;
alter table support_tickets add constraint support_tickets_category_check
  check (category in ('question', 'problem', 'access', 'billing', 'content', 'other', 'report', 'server', 'complaint'));
