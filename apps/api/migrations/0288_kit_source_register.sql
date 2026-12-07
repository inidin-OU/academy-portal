
create table kit_sources (
  id            uuid primary key default gen_random_uuid(),
  url           text not null unique,
  host          text not null,
  title         text,
  trust         text not null default 'unknown' check (trust in ('official', 'expert', 'general', 'low', 'unknown')),
  license       text not null default 'unknown' check (license in ('public_domain', 'official_work', 'cc0', 'cc_by', 'cc_by_sa', 'open_docs', 'copyrighted', 'unknown')),
  use           text not null default 'facts' check (use in ('facts', 'free', 'attribution', 'share_alike')),
  status        text not null default 'pending' check (status in ('pending', 'ok', 'changed', 'withdrawn', 'gone')),
  approval      text check (approval in ('check', 'person', 'contract')),
  approved_by   uuid references accounts (id) on delete set null,
  approved_at   timestamptz,
  basis         text,
  rights        text,
  duties        text[] not null default '{}',
  cautions      text,
  terms_url     text,
  note          text,
  content_hash  text,
  failures      int not null default 0,
  checked_at    timestamptz,
  changed_at    timestamptz,
  next_check_at timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
create index kit_sources_due on kit_sources (next_check_at);
create table kit_source_questions (
  source_id  uuid not null references kit_sources (id) on delete cascade,
  question   text not null,
  topic_key  text not null,
  stage      text not null,
  tsv        tsvector generated always as (to_tsvector('simple', question)) stored,
  created_at timestamptz not null default now(),
  primary key (source_id, question)
);
create index kit_source_questions_tsv on kit_source_questions using gin (tsv);
create table kit_catalog (
  id           uuid primary key default gen_random_uuid(),
  block_id     uuid unique references kit_blocks (id) on delete set null,
  version_id   uuid references kit_block_versions (id) on delete set null,
  topic_key    text not null,
  topic_title  text not null,
  module_title text,
  title        text not null,
  teaches      text not null,
  language     text not null,
  material     jsonb not null default '[]' check (jsonb_typeof(material) = 'array'),
  tsv          tsvector generated always as (to_tsvector('simple', topic_title || ' ' || coalesce(module_title, '') || ' ' || title || ' ' || teaches)) stored,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index kit_catalog_tsv on kit_catalog using gin (tsv);
create table kit_catalog_basis (
  id            uuid primary key default gen_random_uuid(),
  entry_id      uuid not null references kit_catalog (id) on delete cascade,
  claim_key     text not null,
  claim_kind    text not null,
  basis         text not null check (basis in ('source', 'model')),
  source_id     uuid references kit_sources (id) on delete set null,
  status        text not null default 'ok' check (status in ('ok', 'review')),
  note          text,
  checked_at    timestamptz,
  next_check_at timestamptz,
  unique (entry_id, claim_key)
);
create index kit_catalog_basis_source on kit_catalog_basis (source_id);
create index kit_catalog_basis_due on kit_catalog_basis (next_check_at) where basis = 'model';
alter table kit_jobs drop constraint kit_jobs_kind_check;
alter table kit_jobs add constraint kit_jobs_kind_check check (kind in ('write', 'check', 'plan', 'path', 'verify'));
alter table kit_jobs drop constraint kit_jobs_block_check;
alter table kit_jobs add constraint kit_jobs_block_check check ((kind in ('plan', 'path', 'verify')) = (block_id is null));
alter table kit_research add column pruned_at timestamptz;
insert into kit_sources (url, host, title, trust)
select distinct on (s->>'url') s->>'url', regexp_replace(substring(s->>'url' from '^[a-z]+://([^/:?#]+)'), '^www\.', ''), nullif(s->>'title', ''),
       case when s->>'trust' in ('official', 'expert', 'general', 'low') then s->>'trust' else 'unknown' end
from kit_research r, jsonb_array_elements(r.sources) s
where r.answer is not null and s->>'url' ~ '^https?://'
order by s->>'url', r.created_at desc
on conflict (url) do nothing;

insert into kit_source_questions (source_id, question, topic_key, stage, created_at)
select distinct on (k.id, r.question) k.id, r.question, t.key, r.stage, r.created_at
from kit_research r
join kit_topics t on t.id = r.topic_id
cross join lateral jsonb_array_elements(r.sources) s
join kit_sources k on k.url = s->>'url'
where r.answer is not null
order by k.id, r.question, r.created_at desc
on conflict do nothing;
