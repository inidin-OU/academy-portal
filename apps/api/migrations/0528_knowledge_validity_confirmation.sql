-- deploy: expand (ADR 0504)

alter table knowledge_documents
  add column validity_confirmed_at timestamptz,
  add column validity_confirmed_by uuid references users (id) on delete set null,
  add column validity_confirmed_hash text;
comment on column knowledge_documents.validity_confirmed_at is 'When a person confirmed or corrected valid_from, valid_until and doc_version (ADR 0512); null: the analysis'' proposal';
comment on column knowledge_documents.validity_confirmed_by is 'Who confirmed them (ADR 0512)';
comment on column knowledge_documents.validity_confirmed_hash is 'The content_hash they were confirmed for: with other content they are a proposal again (ADR 0512)';
