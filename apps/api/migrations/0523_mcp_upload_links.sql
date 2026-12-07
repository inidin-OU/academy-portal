-- deploy: expand (ADR 0504)
create table if not exists mcp_upload_links (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid references tenants (id) on delete cascade,
  subject_id    uuid not null,
  token_hash    text not null,
  access_token_id   uuid references access_tokens (id) on delete cascade,
  account_token_id  uuid references account_access_tokens (id) on delete cascade,
  key_hash      text not null unique,
  tool          text not null,
  args          jsonb not null default '{}',
  content_type  text not null,
  size_bytes    bigint not null check (size_bytes > 0),
  sha256        text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  used_at       timestamptz,
  finished_at   timestamptz,
  status        int,
  result        jsonb,
  check ((access_token_id is null) <> (account_token_id is null))
);
create index if not exists mcp_upload_links_subject_idx on mcp_upload_links (subject_id);
create index if not exists mcp_upload_links_expires_idx on mcp_upload_links (expires_at);
create index if not exists mcp_upload_links_access_token_idx on mcp_upload_links (access_token_id);
create index if not exists mcp_upload_links_account_token_idx on mcp_upload_links (account_token_id);

alter table mcp_upload_links enable row level security;
create policy tenant_isolation on mcp_upload_links
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on mcp_upload_links to academy_app;
