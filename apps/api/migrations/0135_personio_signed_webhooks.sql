alter table hr_connections
  add column hook_company_id text,
  add column hook_secrets jsonb,
  add column hook_revision integer not null default 1,
  add column hook_needs_setup boolean not null default false,
  add column hook_requested_seq bigint not null default 0,
  add column hook_processed_seq bigint not null default 0,
  add column hook_received_at timestamptz,
  add column hook_retry_at timestamptz,
  add constraint hr_connections_tenant_identity unique (tenant_id, id);
update hr_connections set hook_needs_setup = true, hook_token_hash = null where hook_token_hash is not null;

create table hr_hook_receipts (
  tenant_id uuid not null,
  connection_id uuid not null,
  event_hash text not null,
  received_at timestamptz not null default now(),
  primary key (connection_id, event_hash),
  foreign key (tenant_id, connection_id) references hr_connections (tenant_id, id) on delete cascade
);
create index hr_hook_receipts_age on hr_hook_receipts (received_at);
alter table hr_hook_receipts enable row level security;
create policy tenant_isolation on hr_hook_receipts
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on hr_hook_receipts to academy_app;
