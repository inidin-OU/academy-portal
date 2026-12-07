-- deploy: expand (ADR 0482)
create table knowledge_review_connections (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null unique references tenants (id) on delete cascade,
  base_url      text not null,
  api_key       text,
  model         text not null,
  server        text check (server in ('vllm', 'ollama', 'llamacpp')),
  address       text,
  cert_sha256   text,
  state         text not null default 'ok' check (state in ('ok', 'changed', 'failed')),
  check_error   text,
  checked_at    timestamptz,
  declared_by   uuid references users (id) on delete set null,
  declared_at   timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table knowledge_review_connections enable row level security;
create policy tenant_isolation on knowledge_review_connections
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on knowledge_review_connections to academy_app;
alter table tenants
  add column knowledge_protection text not null default 'off'
    check (knowledge_protection in ('off', 'requested', 'on', 'declined'));
grant update (knowledge_protection) on tenants to academy_app;

create table knowledge_protection_requests (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  responsibility   text not null,
  purpose_basis    text not null,
  contract_flow    text not null,
  readiness        text not null,
  requested_by     uuid references users (id) on delete set null,
  requested_at     timestamptz not null default now(),
  decision         text check (decision in ('approved', 'declined')),
  decided_by       text,
  decided_at       timestamptz,
  note             text
);
create index knowledge_protection_requests_open_idx on knowledge_protection_requests (requested_at) where decision is null;
alter table knowledge_protection_requests enable row level security;
create policy tenant_isolation on knowledge_protection_requests
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert on knowledge_protection_requests to academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, update on knowledge_protection_requests to academy_admin_core;
  end if;
end $$;
alter table knowledge_documents add column stored_at timestamptz;
