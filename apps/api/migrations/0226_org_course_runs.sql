
alter table generation_runs
  add column tenant_id uuid references tenants (id) on delete cascade,
  add column owner_user_id uuid references users (id) on delete cascade,
  add column language text,
  add column domain text;
create index generation_runs_tenant_idx on generation_runs (tenant_id, created_at desc) where tenant_id is not null;
create table org_facts (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  run_id       uuid references generation_runs (id) on delete set null,
  text         text not null,
  language     text not null,
  domain       text not null default 'general',
  source_kind  text not null check (source_kind in ('document', 'web')),
  document_id  uuid references knowledge_documents (id) on delete cascade,
  url          text,
  title        text,
  quote        text,
  status       text not null default 'checked' check (status in ('checked', 'confirmed', 'rejected')),
  valid_from   date,
  reviewed_by  uuid references users (id) on delete set null,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index org_facts_tenant_idx on org_facts (tenant_id, created_at desc);
create index org_facts_run_idx on org_facts (run_id);
alter table org_facts enable row level security;
create policy tenant_isolation on org_facts
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, update on org_facts to academy_app;
create table course_facts (
  tenant_id           uuid not null references tenants (id) on delete cascade,
  course_id           uuid not null references courses (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  fact_id             uuid not null references org_facts (id) on delete cascade,
  number              integer not null,
  primary key (learning_object_id, fact_id)
);
create index course_facts_fact_idx on course_facts (fact_id);
create index course_facts_course_idx on course_facts (course_id);
alter table course_facts enable row level security;
create policy tenant_isolation on course_facts
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select on course_facts to academy_app;
alter table course_flashcards add column fact_id uuid references org_facts (id) on delete set null;
alter table courses add column owner_user_id uuid references users (id) on delete set null;
