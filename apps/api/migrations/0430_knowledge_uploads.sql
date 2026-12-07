alter table knowledge_connectors add column for_uploads boolean not null default false;
create unique index knowledge_connectors_uploads on knowledge_connectors (tenant_id) where for_uploads;
alter table knowledge_documents
  add column origin        text check (origin in ('own', 'licensed_permanent', 'licensed_analysis')),
  add column licence_proof text,
  add column declaration   text,
  add column uploaded_by   uuid references users (id) on delete set null,
  add column uploaded_at   timestamptz,
  add column held          boolean not null default false,
  add column expires_at    timestamptz,
  add constraint knowledge_documents_licence_proof check (origin is distinct from 'licensed_permanent' or coalesce(licence_proof, '') <> ''),
  add constraint knowledge_documents_declared check (origin is null or origin = 'licensed_analysis' or declaration is not null);

alter table knowledge_documents drop constraint knowledge_documents_status_check;
alter table knowledge_documents add constraint knowledge_documents_status_check
  check (status in ('awaiting_content', 'pending', 'processing', 'quarantined', 'ready', 'review', 'excluded', 'skipped', 'failed'));

create index knowledge_documents_expiry on knowledge_documents (expires_at) where expires_at is not null;
create index knowledge_documents_held on knowledge_documents (tenant_id) where held;
alter table tenants add column knowledge_held_notified_at timestamptz;
