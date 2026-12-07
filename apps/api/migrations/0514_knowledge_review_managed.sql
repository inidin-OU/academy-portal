-- deploy: expand (ADR 0486)
create table knowledge_review_managed (
  tenant_id        uuid primary key references tenants (id) on delete cascade,
  base_url         text not null,
  api_key          text,
  model            text not null,
  ca_cert          text,
  server           text check (server in ('vllm', 'ollama', 'llamacpp')),
  address          text,
  cert_sha256      text,
  state            text not null default 'ok' check (state in ('ok', 'changed', 'failed')),
  check_error      text,
  checked_at       timestamptz,
  org_enabled      boolean not null default true,
  org_switched_by  uuid references users (id) on delete set null,
  org_switched_at  timestamptz,
  set_by           text,
  set_at           timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
alter table knowledge_review_managed enable row level security;
create policy tenant_isolation on knowledge_review_managed
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select on knowledge_review_managed to academy_app;
grant update (state, check_error, checked_at, org_enabled, org_switched_by, org_switched_at, updated_at)
  on knowledge_review_managed to academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, update, delete on knowledge_review_managed to academy_admin_core;
  end if;
end $$;
