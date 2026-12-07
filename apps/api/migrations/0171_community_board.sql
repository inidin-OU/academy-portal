
drop trigger if exists community_account_changed on accounts;
drop trigger if exists community_trainer_changed on creative_trainers;
drop function if exists community_account_changed();
drop function if exists community_trainer_changed();
drop table if exists community_jobs, community_blocks, community_moderators, community_identities, community_settings;

create table community_areas (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('general', 'organisation', 'class', 'creative')),
  tenant_id    uuid references tenants (id) on delete cascade,
  class_id     uuid unique references classes (id) on delete cascade,
  space_id     uuid unique references creative_spaces (id) on delete cascade,
  title        text not null check (length(title) between 1 and 120),
  description  text not null default '' check (length(description) <= 2000),
  moderators_post boolean not null default false,
  questions    boolean not null default false,
  position     integer not null default 0,
  archived     boolean not null default false,
  created_by   uuid references accounts (id) on delete set null,
  created_at   timestamptz not null default now(),
  check (case kind
    when 'general' then tenant_id is null and class_id is null and space_id is null
    when 'organisation' then tenant_id is not null and class_id is null and space_id is null
    when 'class' then tenant_id is not null and class_id is not null and space_id is null
    else class_id is null and space_id is not null end)
);
create index community_areas_tenant_idx on community_areas (tenant_id, position);
create table community_moderators (
  account_id uuid primary key references accounts (id) on delete cascade,
  granted_by uuid references accounts (id) on delete set null,
  granted_at timestamptz not null default now()
);
create table community_org_settings (
  tenant_id     uuid primary key references tenants (id) on delete cascade,
  hide_general  boolean not null default false,
  updated_by    uuid references accounts (id) on delete set null,
  updated_at    timestamptz not null default now()
);

create table community_topics (
  id            uuid primary key default gen_random_uuid(),
  area_id       uuid not null references community_areas (id) on delete cascade,
  title         text not null check (length(title) between 1 and 200),
  author_id     uuid references accounts (id) on delete set null,
  pinned        boolean not null default false,
  closed        boolean not null default false,
  solution_id   uuid,
  posts         integer not null default 0,
  last_post_at  timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
create index community_topics_area_idx on community_topics (area_id, pinned desc, last_post_at desc);

create table community_posts (
  id          uuid primary key default gen_random_uuid(),
  topic_id    uuid not null references community_topics (id) on delete cascade,
  author_id   uuid references accounts (id) on delete set null,
  reply_to    uuid references community_posts (id) on delete set null,
  body        text not null check (length(body) <= 20000),
  hidden      boolean not null default false,
  edited_at   timestamptz,
  deleted_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index community_posts_topic_idx on community_posts (topic_id, created_at);
create index community_posts_search_idx on community_posts using gin (to_tsvector('simple', body));
alter table community_topics add constraint community_topics_solution_fk foreign key (solution_id) references community_posts (id) on delete set null;

create table community_likes (
  post_id    uuid not null references community_posts (id) on delete cascade,
  account_id uuid not null references accounts (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, account_id)
);

create table community_reads (
  topic_id   uuid not null references community_topics (id) on delete cascade,
  account_id uuid not null references accounts (id) on delete cascade,
  read_at    timestamptz not null default now(),
  primary key (topic_id, account_id)
);

create table community_reports (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references community_posts (id) on delete cascade,
  reporter_id uuid references accounts (id) on delete set null,
  reason      text not null check (length(reason) between 1 and 1000),
  resolved_at timestamptz,
  resolved_by uuid references accounts (id) on delete set null,
  outcome     text check (outcome in ('kept', 'hidden')),
  created_at  timestamptz not null default now(),
  unique (post_id, reporter_id)
);
create index community_reports_open_idx on community_reports (created_at) where resolved_at is null;
create table community_mutes (
  area_id    uuid not null references community_areas (id) on delete cascade,
  account_id uuid not null references accounts (id) on delete cascade,
  until      timestamptz not null,
  reason     text not null check (length(reason) between 1 and 500),
  muted_by   uuid references accounts (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (area_id, account_id)
);
insert into community_areas (kind, title, description, position, moderators_post, questions) values
  ('general', 'Ankündigungen', 'Neuigkeiten des Plattformteams.', 0, true, false),
  ('general', 'Ankommen und Orientierung', 'Neu hier? Stell dich vor und frag, wie die Academy funktioniert.', 1, false, true),
  ('general', 'Fragen zum Lernen', 'Fragen zu Kursen, Lernwegen und Methoden.', 2, false, true),
  ('general', 'Lerngruppen', 'Mitlernende finden und sich verabreden.', 3, false, false),
  ('general', 'Design und Kreativität', 'Gestaltung, Werkzeuge und kreative Prozesse.', 4, false, false),
  ('general', 'Projekte zeigen', 'Arbeiten, die du bewusst teilen möchtest.', 5, false, false);
