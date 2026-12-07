
create table kit_topics (
  id              uuid primary key default gen_random_uuid(),
  key             text not null unique check (key ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  title           text not null,
  description     text not null default '',
  language        text not null check (language in ('de', 'en', 'fr', 'es', 'it')),
  lab_language    text check (lab_language in ('python', 'javascript', 'go', 'java', 'powershell', 'php')),
  runtime_version text,
  created_by      uuid references accounts (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create table kit_competencies (
  id         uuid primary key default gen_random_uuid(),
  topic_id   uuid not null references kit_topics (id) on delete cascade,
  key        text not null,
  title      text not null,
  observable text not null,
  level      text not null check (level in ('beginner', 'intermediate', 'advanced', 'expert')),
  mandatory  boolean not null default true,
  evidence   text not null,
  position   int not null,
  unique (topic_id, key)
);

create table kit_competency_requires (
  competency_id uuid not null references kit_competencies (id) on delete cascade,
  requires_id   uuid not null references kit_competencies (id) on delete cascade,
  primary key (competency_id, requires_id),
  check (competency_id <> requires_id)
);
create index kit_competency_requires_requires on kit_competency_requires (requires_id);
create table kit_blocks (
  id         uuid primary key default gen_random_uuid(),
  topic_id   uuid not null references kit_topics (id) on delete cascade,
  key        text not null,
  title      text not null,
  minutes    int not null check (minutes between 3 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (topic_id, key)
);

create table kit_block_competencies (
  block_id      uuid not null references kit_blocks (id) on delete cascade,
  competency_id uuid not null references kit_competencies (id),
  role          text not null check (role in ('teaches', 'practises', 'proves')),
  primary key (block_id, competency_id)
);
create index kit_block_competencies_competency on kit_block_competencies (competency_id);
create table kit_block_versions (
  id              uuid primary key default gen_random_uuid(),
  block_id        uuid not null references kit_blocks (id) on delete cascade,
  content_version int not null check (content_version >= 1),
  runtime_version text,
  language        text not null check (language in ('de', 'en', 'fr', 'es', 'it')),
  variant         text not null check (variant in ('base', 'short', 'practice', 'translation')),
  based_on        uuid references kit_block_versions (id),
  status          text not null default 'draft' check (status in ('draft', 'approved', 'blocked')),
  author          jsonb,
  body            jsonb not null,
  body_hash       text not null,
  checks          jsonb not null default '{}',
  created_by      uuid references accounts (id) on delete set null,
  approved_by     uuid references accounts (id) on delete set null,
  approved_at     timestamptz,
  blocked_by      uuid references accounts (id) on delete set null,
  blocked_at      timestamptz,
  blocked_reason  text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (block_id, content_version, variant, language),
  check ((variant = 'base') = (based_on is null))
);
create index kit_block_versions_based_on on kit_block_versions (based_on) where based_on is not null;
create table kit_modules (
  id         uuid primary key default gen_random_uuid(),
  topic_id   uuid not null references kit_topics (id) on delete cascade,
  key        text not null,
  title      text not null,
  goal       text not null,
  final_task jsonb not null,
  position   int not null default 0,
  updated_at timestamptz not null default now(),
  unique (topic_id, key)
);

create table kit_module_blocks (
  module_id uuid not null references kit_modules (id) on delete cascade,
  block_id  uuid not null references kit_blocks (id),
  position  int not null,
  primary key (module_id, block_id)
);
create table kit_projects (
  id          uuid primary key default gen_random_uuid(),
  topic_id    uuid not null references kit_topics (id) on delete cascade,
  account_id  uuid references accounts (id) on delete cascade,
  key         text not null,
  title       text not null,
  summary     text not null,
  spec        text not null,
  authors     jsonb not null default '{}',
  status      text not null default 'draft' check (status in ('draft', 'approved')),
  based_on    uuid references kit_projects (id) on delete set null,
  approved_by uuid references accounts (id) on delete set null,
  approved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index kit_projects_template_key on kit_projects (topic_id, key) where account_id is null;
create unique index kit_projects_own_key on kit_projects (account_id, topic_id, key) where account_id is not null;

create table kit_milestones (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references kit_projects (id) on delete cascade,
  key        text not null,
  position   int not null,
  title      text not null,
  goal       text not null,
  tests      jsonb not null default '[]' check (jsonb_typeof(tests) = 'array'),
  unique (project_id, key)
);

create table kit_milestone_competencies (
  milestone_id  uuid not null references kit_milestones (id) on delete cascade,
  competency_id uuid not null references kit_competencies (id),
  primary key (milestone_id, competency_id)
);
create index kit_milestone_competencies_competency on kit_milestone_competencies (competency_id);
create table kit_compositions (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references kit_projects (id) on delete cascade,
  number          int not null,
  status          text not null default 'current' check (status in ('current', 'superseded')),
  runtime_version text,
  created_by      uuid references accounts (id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (project_id, number)
);
create unique index kit_compositions_current on kit_compositions (project_id) where status = 'current';

create table kit_composition_items (
  composition_id   uuid not null references kit_compositions (id) on delete cascade,
  position         int not null,
  part             text not null check (part in ('basics', 'project', 'closing', 'elective')),
  module_key       text,
  block_version_id uuid references kit_block_versions (id),
  milestone        jsonb,
  primary key (composition_id, position),
  check (num_nonnulls(block_version_id, milestone) = 1)
);
create index kit_composition_items_version on kit_composition_items (block_version_id) where block_version_id is not null;
