
create table kit_topic_sources (
  topic_id   uuid not null references kit_topics (id) on delete cascade,
  source_id  uuid not null references kit_sources (id) on delete cascade,
  scope      text not null default 'page' check (scope in ('page', 'section')),
  root_id    uuid references kit_sources (id) on delete cascade,
  added_by   uuid references accounts (id) on delete set null,
  added_at   timestamptz not null default now(),
  primary key (topic_id, source_id)
);
create index kit_topic_sources_root on kit_topic_sources (root_id);
alter table kit_topics add column sources_only boolean not null default false;
