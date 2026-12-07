alter table tenants add column knowledge_sources boolean not null default false;

create table knowledge_connectors (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants (id) on delete cascade,
  name            text not null,
  mode            text not null check (mode in ('customer', 'hosted')),
  connector_type  text not null,
  manifest        jsonb,
  version         text,
  settings        jsonb not null default '{}',
  secrets         jsonb,
  local_status    jsonb not null default '{}',
  token_hash      text not null unique,
  token_prefix    text not null,
  hostname        text,
  last_seen_at    timestamptz,
  revoked_at      timestamptz,
  created_by      uuid references users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index knowledge_connectors_tenant_idx on knowledge_connectors (tenant_id);

create table knowledge_sources (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references tenants (id) on delete cascade,
  connector_id       uuid not null references knowledge_connectors (id) on delete cascade,
  name               text not null,
  settings           jsonb not null default '{}',
  content_policy     text not null default 'files_allowed' check (content_policy in ('markdown_only', 'files_allowed')),
  audience_all       boolean not null default true,
  sync_every         interval not null default '6 hours',
  next_sync_at       timestamptz not null default now(),
  sync_requested_at  timestamptz,
  cursor             text,
  paused             boolean not null default false,
  last_sync_at       timestamptz,
  last_run           jsonb,
  created_by         uuid references users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index knowledge_sources_connector_idx on knowledge_sources (connector_id);

create table knowledge_source_classes (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  source_id  uuid not null references knowledge_sources (id) on delete cascade,
  class_id   uuid not null references classes (id) on delete cascade,
  primary key (source_id, class_id)
);

create table knowledge_documents (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants (id) on delete cascade,
  source_id       uuid not null references knowledge_sources (id) on delete cascade,
  external_id     text not null,
  content_type    text not null default 'document',
  path            text not null,
  link            text,
  title           text not null,
  mime            text,
  size            bigint,
  modified_at     timestamptz,
  etag            text not null,
  content_hash    text,
  language        text,
  status          text not null default 'awaiting_content'
                  check (status in ('awaiting_content', 'pending', 'processing', 'ready', 'review', 'excluded', 'skipped', 'failed')),
  status_reason   text,
  restricted      boolean,
  summary         text,
  reasons         text,
  doc_type        text,
  training_value  text check (training_value in ('high', 'medium', 'low', 'none')),
  sensitivity     text check (sensitivity in ('internal', 'confidential', 'personal')),
  personal_data   boolean,
  department      text,
  valid_from      date,
  valid_until     date,
  doc_version     text,
  duplicate_of    uuid references knowledge_documents (id) on delete set null,
  analysis_model  text,
  analysed_at     timestamptz,
  decision        text check (decision in ('release', 'exclude')),
  decided_by      uuid references users (id) on delete set null,
  decided_at      timestamptz,
  attempts        int not null default 0,
  run_after       timestamptz not null default now(),
  locked_until    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (source_id, external_id)
);
create index knowledge_documents_due_idx on knowledge_documents (run_after) where status = 'pending';
create index knowledge_documents_tenant_idx on knowledge_documents (tenant_id, status);
create index knowledge_documents_hash_idx on knowledge_documents (tenant_id, content_hash);
create table knowledge_document_chunks (
  id           bigint generated always as identity primary key,
  tenant_id    uuid not null references tenants (id) on delete cascade,
  document_id  uuid not null references knowledge_documents (id) on delete cascade,
  seq          int not null,
  heading      text not null default '',
  text         text not null,
  lang         regconfig not null default 'simple',
  tsv          tsvector not null,
  unique (document_id, seq)
);
create index knowledge_document_chunks_tsv_idx on knowledge_document_chunks using gin (tsv);

create table knowledge_topics (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  name         text not null,
  description  text not null default '',
  parent_id    uuid references knowledge_topics (id) on delete set null,
  status       text not null default 'proposed' check (status in ('proposed', 'confirmed')),
  skill_id     uuid references skills (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index knowledge_topics_name_idx on knowledge_topics (tenant_id, lower(name));

create table knowledge_document_topics (
  tenant_id    uuid not null references tenants (id) on delete cascade,
  document_id  uuid not null references knowledge_documents (id) on delete cascade,
  topic_id     uuid not null references knowledge_topics (id) on delete cascade,
  confidence   real not null default 1,
  primary key (document_id, topic_id)
);
create index knowledge_document_topics_topic_idx on knowledge_document_topics (topic_id);
create table knowledge_jobs (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  kind          text not null check (kind in ('taxonomy', 'classify')),
  status        text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  state         jsonb not null default '{}',
  error         text,
  attempts      int not null default 0,
  run_after     timestamptz not null default now(),
  locked_until  timestamptz,
  created_by    uuid references users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index knowledge_jobs_due_idx on knowledge_jobs (run_after) where status in ('queued', 'running');

do $$
declare t text;
begin
  foreach t in array array['knowledge_connectors', 'knowledge_sources', 'knowledge_source_classes', 'knowledge_documents',
                           'knowledge_document_chunks', 'knowledge_topics', 'knowledge_document_topics', 'knowledge_jobs'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
grant usage on sequence knowledge_document_chunks_id_seq to academy_app;
