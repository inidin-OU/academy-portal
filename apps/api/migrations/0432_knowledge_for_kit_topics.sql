create table knowledge_source_kit_topics (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  source_id  uuid not null references knowledge_sources (id) on delete cascade,
  topic_id   uuid not null references kit_topics (id) on delete cascade,
  added_by   uuid references users (id) on delete set null,
  added_at   timestamptz not null default now(),
  primary key (source_id, topic_id)
);
create index knowledge_source_kit_topics_topic on knowledge_source_kit_topics (topic_id);
alter table knowledge_source_kit_topics enable row level security;
create policy tenant_isolation on knowledge_source_kit_topics
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
alter table kit_sources add column origin text not null default 'found' check (origin in ('own', 'licensed_permanent', 'licensed_analysis', 'found'));
grant select, insert, update, delete on knowledge_source_kit_topics to academy_app;
