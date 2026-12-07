
alter table kit_jobs alter column block_id drop not null;
alter table kit_jobs drop constraint kit_jobs_kind_check;
alter table kit_jobs add constraint kit_jobs_kind_check check (kind in ('write', 'check', 'plan'));
alter table kit_jobs add constraint kit_jobs_block_check check ((kind = 'plan') = (block_id is null));
alter table kit_jobs
  add column stepwise    boolean not null default false,
  add column wait_reason text check (wait_reason in ('cost', 'step')),
  add column output      jsonb;
alter table kit_topics add column plan jsonb;
alter table kit_blocks add column brief text not null default '';
create table kit_research (
  id         uuid primary key default gen_random_uuid(),
  topic_id   uuid not null references kit_topics (id) on delete cascade,
  job_id     uuid references kit_jobs (id) on delete set null,
  stage      text not null,
  question   text not null,
  why        text not null default '',
  answer     text,
  sources    jsonb not null default '[]' check (jsonb_typeof(sources) = 'array'),
  cost_eur   numeric(10, 4) not null default 0,
  created_at timestamptz not null default now()
);
create index kit_research_topic on kit_research (topic_id, created_at desc);
create index kit_research_question on kit_research (topic_id, lower(question));
