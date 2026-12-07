alter table integration_settings drop constraint integration_settings_provider_check;
alter table integration_settings add constraint integration_settings_provider_check
  check (provider in ('heygen', 'synthesia', 'liveavatar', 'deepl', 'bfl', 'openai', 'pexels', 'pixabay', 'speech', 'embeddings'));

alter table knowledge_documents
  add column embedded_model text,
  add column embedded_at timestamptz,
  add column embed_locked_until timestamptz,
  add column near_duplicate_of uuid references knowledge_documents (id) on delete set null;

alter table knowledge_jobs drop constraint knowledge_jobs_kind_check;
alter table knowledge_jobs add constraint knowledge_jobs_kind_check check (kind in ('taxonomy', 'classify', 'conflicts'));
create or replace function knowledge_vectors_setup() returns boolean language plpgsql as $$
begin
  if not exists (select 1 from pg_extension where extname = 'vector') then
    return false;
  end if;
  execute $sql$
    create table if not exists knowledge_chunk_vectors (
      chunk_id   bigint primary key references knowledge_document_chunks (id) on delete cascade,
      tenant_id  uuid not null references tenants (id) on delete cascade,
      model      text not null,
      dims       int not null,
      embedding  vector not null
    )$sql$;
  execute 'create index if not exists knowledge_chunk_vectors_tenant_idx on knowledge_chunk_vectors (tenant_id, model, dims)';
  execute $sql$
    create table if not exists knowledge_document_vectors (
      document_id  uuid primary key references knowledge_documents (id) on delete cascade,
      tenant_id    uuid not null references tenants (id) on delete cascade,
      model        text not null,
      dims         int not null,
      embedding    vector not null
    )$sql$;
  execute 'create index if not exists knowledge_document_vectors_tenant_idx on knowledge_document_vectors (tenant_id, model, dims)';
  execute 'alter table knowledge_chunk_vectors enable row level security';
  execute 'alter table knowledge_document_vectors enable row level security';
  if not exists (select 1 from pg_policies where tablename = 'knowledge_chunk_vectors') then
    execute $p$create policy tenant_isolation on knowledge_chunk_vectors
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$;
  end if;
  if not exists (select 1 from pg_policies where tablename = 'knowledge_document_vectors') then
    execute $p$create policy tenant_isolation on knowledge_document_vectors
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$;
  end if;
  execute 'grant select, insert, update, delete on knowledge_chunk_vectors, knowledge_document_vectors to academy_app';
  return true;
end
$$;
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'vector') then
    begin
      create extension if not exists vector;
    exception when insufficient_privilege then
      null;
    end;
  end if;
end $$;
select knowledge_vectors_setup();
create table knowledge_conflicts (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  document_a   uuid not null references knowledge_documents (id) on delete cascade,
  document_b   uuid not null references knowledge_documents (id) on delete cascade,
  summary      text not null,
  status       text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  hashes       text not null,
  decided_by   uuid references users (id) on delete set null,
  decided_at   timestamptz,
  created_at   timestamptz not null default now(),
  unique (document_a, document_b),
  check (document_a < document_b)
);
create index knowledge_conflicts_tenant_idx on knowledge_conflicts (tenant_id, status);
create table course_generations (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  created_by    uuid references users (id) on delete set null,
  request       jsonb not null,
  status        text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  stage         text not null default 'outline' check (stage in ('outline', 'lessons', 'writing', 'done')),
  progress      jsonb not null default '{}',
  state         jsonb not null default '{}',
  course_id     uuid references courses (id) on delete set null,
  error         text,
  attempts      int not null default 0,
  run_after     timestamptz not null default now(),
  locked_until  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index course_generations_due_idx on course_generations (run_after) where status in ('queued', 'running');
create index course_generations_tenant_idx on course_generations (tenant_id, created_at desc);

create table course_sources (
  id                  bigint generated always as identity primary key,
  tenant_id           uuid not null references tenants (id) on delete cascade,
  course_id           uuid not null references courses (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  document_id         uuid references knowledge_documents (id) on delete set null,
  document_title      text not null,
  content_hash        text,
  chunk_ids           bigint[] not null default '{}',
  unique (learning_object_id, document_id)
);
create index course_sources_course_idx on course_sources (course_id);
create index course_sources_document_idx on course_sources (document_id);

alter table courses add column ai_generated boolean not null default false;

do $$
declare t text;
begin
  foreach t in array array['knowledge_conflicts', 'course_generations', 'course_sources'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
grant usage on sequence course_sources_id_seq to academy_app;
