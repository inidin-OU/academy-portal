-- deploy: expand (ADR 0466)
alter table knowledge_documents
  add column people text check (people in ('none', 'mentions', 'about_people')),
  add column people_certain boolean,
  add column special_categories boolean,
  add column redactions jsonb,
  add column cut_passages integer not null default 0;
