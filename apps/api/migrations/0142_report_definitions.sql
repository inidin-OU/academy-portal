create table report_definitions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  owner_id uuid not null,
  name text not null,
  spec jsonb not null,
  shared boolean not null default false,
  cadence text not null default 'none' check (cadence in ('none', 'weekly', 'monthly')),
  recipient_ids uuid[] not null default '{}',
  version integer not null default 1,
  next_run_at timestamptz,
  last_sent_at timestamptz,
  last_error text check (last_error in ('delivery_failed', 'access_revoked', 'recipient_skipped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, name),
  unique (tenant_id, id),
  foreign key (tenant_id, owner_id) references users(tenant_id, id) on delete cascade,
  check ((cadence = 'none') = (next_run_at is null)),
  check (cardinality(recipient_ids) <= 20)
);
create index report_definitions_due_idx on report_definitions(next_run_at) where next_run_at is not null;
create table report_definition_deliveries (
  tenant_id uuid not null references tenants(id) on delete cascade,
  definition_id uuid not null,
  scheduled_for timestamptz not null,
  claim_id uuid not null default gen_random_uuid(),
  claimed_until timestamptz not null,
  attempts integer not null default 1,
  sent_to uuid[] not null default '{}',
  sent_at timestamptz,
  primary key (definition_id, scheduled_for),
  foreign key (tenant_id, definition_id) references report_definitions(tenant_id, id) on delete cascade
);
alter table report_definitions enable row level security;
alter table report_definition_deliveries enable row level security;
create policy report_definition_read on report_definitions for select
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    and (shared or owner_id = nullif(current_setting('app.user_id', true), '')::uuid or current_setting('app.system', true) = 'on'));
create policy report_definition_write on report_definitions for all
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    and (owner_id = nullif(current_setting('app.user_id', true), '')::uuid or current_setting('app.system', true) = 'on'))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    and (owner_id = nullif(current_setting('app.user_id', true), '')::uuid or current_setting('app.system', true) = 'on'));
create policy report_definition_delivery_owner on report_definition_deliveries
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and current_setting('app.system', true) = 'on');
grant select, insert, update, delete on report_definitions, report_definition_deliveries to academy_app;
