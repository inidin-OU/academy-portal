alter table tenants add column knowledge_for_learners boolean not null default false;

alter table mentor_conversations
  add column scope text not null default 'courses' check (scope in ('courses', 'knowledge'));
alter table mentor_messages add column sealed_refs jsonb;
