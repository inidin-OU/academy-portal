-- deploy: expand (ADR 0534)
alter table knowledge_documents add column if not exists copy_protected boolean not null default false;
alter table knowledge_documents add column if not exists copy_protected_confirmed_by uuid;
alter table knowledge_documents add column if not exists copy_protected_confirmed_at timestamptz;
