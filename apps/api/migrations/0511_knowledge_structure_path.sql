-- deploy: expand (ADR 0479)
alter table knowledge_documents
  add column people_use text check (people_use in ('structure', 'drop')),
  add column clean_title text,
  add column clean_path text;
