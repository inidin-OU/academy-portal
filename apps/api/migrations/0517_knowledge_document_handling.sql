-- deploy: expand (ADR 0494)
alter table knowledge_documents
  add column if not exists handling text not null default 'auto'
    check (handling in ('auto', 'skip', 'force', 'search_only')),
  add column if not exists handling_by uuid references users (id) on delete set null,
  add column if not exists handling_at timestamptz,
  add column if not exists stage text check (stage is null or stage in ('analysing', 'people', 'structure'));
