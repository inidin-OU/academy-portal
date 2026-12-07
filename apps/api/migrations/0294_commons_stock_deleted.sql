-- backup before: commons_claims commons_claim_topics commons_evidence commons_claim_votes commons_reviews commons_run_claims commons_passages course_claims course_flashcards course_facts org_facts

create table run_claims (
  id             uuid primary key default gen_random_uuid(),
  run_id         uuid not null references generation_runs (id) on delete cascade,
  text           text not null check (length(text) between 5 and 1000),
  normalized     text not null,
  text_en        text,
  normalized_en  text,
  language       text not null,
  domain         text not null default 'general',
  regulated      boolean not null default false,
  status         text not null default 'pending' check (status in ('pending', 'confirmed', 'human_confirmed', 'consensus', 'single_source', 'disputed', 'rejected', 'expired')),
  seals          jsonb not null default '{}'::jsonb,
  check_by       date,
  valid_from     date,
  valid_until    date,
  origin         text not null default 'source' check (origin in ('source', 'recall')),
  time_sensitive boolean,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (run_id, normalized)
);
create index run_claims_english on run_claims (run_id, normalized_en) where normalized_en is not null;
create table run_passages (
  id          uuid primary key default gen_random_uuid(),
  run_id      uuid not null references generation_runs (id) on delete cascade,
  source_id   uuid not null references commons_sources (id) on delete cascade,
  seq         integer not null,
  heading     text,
  text        text not null,
  tsv         tsvector generated always as (to_tsvector('simple', coalesce(heading, '') || ' ' || text)) stored,
  created_at  timestamptz not null default now(),
  unique (run_id, source_id, seq)
);
create index run_passages_tsv on run_passages using gin (tsv);

create table run_claim_evidence (
  id            uuid primary key default gen_random_uuid(),
  claim_id      uuid not null references run_claims (id) on delete cascade,
  source_id     uuid not null references commons_sources (id) on delete cascade,
  passage_id    uuid references run_passages (id) on delete set null,
  stance        text not null check (stance in ('supports', 'contradicts', 'unclear')),
  excerpt       text check (excerpt is null or length(excerpt) <= 600),
  facts_match   boolean,
  checker       text not null,
  stated_at     date,
  applies_from  date,
  created_at    timestamptz not null default now(),
  unique (claim_id, source_id, checker)
);
create index run_claim_evidence_source on run_claim_evidence (source_id);

create table run_claim_votes (
  claim_id   uuid not null references run_claims (id) on delete cascade,
  voter      text not null,
  model      text not null,
  question   text not null,
  answer     text not null,
  verdict    text not null check (verdict in ('agrees', 'differs', 'unsure')),
  created_at timestamptz not null default now(),
  primary key (claim_id, voter)
);
insert into run_claims (id, run_id, text, normalized, text_en, normalized_en, language, domain, regulated, status, seals, check_by, valid_from, valid_until, origin, time_sensitive, created_at, updated_at)
select id, run_id, text, normalized, text_en, normalized_en, language, domain, regulated, status, seals, check_by, valid_from, valid_until, origin, time_sensitive, created_at, updated_at
from commons_claims where run_id is not null;
insert into run_passages (id, run_id, source_id, seq, heading, text, created_at)
select id, run_id, source_id, seq, heading, text, created_at from commons_passages where run_id is not null and text is not null;
insert into run_claim_evidence (id, claim_id, source_id, passage_id, stance, excerpt, facts_match, checker, stated_at, applies_from, created_at)
select e.id, e.claim_id, e.source_id, (select p.id from run_passages p where p.id = e.passage_id), e.stance, e.excerpt, e.facts_match, e.checker, e.stated_at, e.applies_from, e.created_at
from commons_evidence e join commons_claims c on c.id = e.claim_id where c.run_id is not null;
insert into run_claim_votes (claim_id, voter, model, question, answer, verdict, created_at)
select v.claim_id, v.voter, v.model, v.question, v.answer, v.verdict, v.created_at
from commons_claim_votes v join commons_claims c on c.id = v.claim_id where c.run_id is not null;

insert into platform_settings (key, value)
values ('commonsStockDeleted', jsonb_build_object(
  'claims', (select count(*) from commons_claims where run_id is null),
  'passages', (select count(*) from commons_passages where run_id is null),
  'evidence', (select count(*) from commons_evidence e join commons_claims c on c.id = e.claim_id where c.run_id is null),
  'votes', (select count(*) from commons_claim_votes v join commons_claims c on c.id = v.claim_id where c.run_id is null),
  'reviews', (select count(*) from commons_reviews),
  'courseClaims', (select count(*) from course_claims),
  'webFacts', (select count(*) from org_facts f where f.source_kind = 'web'
                 and not exists (select 1 from generation_runs r where r.id = f.run_id and r.status in ('queued', 'running', 'waiting'))),
  'at', now(),
  'audited', false))
on conflict (key) do update set value = excluded.value, updated_at = now();

alter table course_flashcards drop column claim_id;
drop table commons_claim_topics;
drop table commons_reviews;
drop table commons_run_claims;
drop table commons_claim_votes;
drop table commons_evidence;
drop table course_claims;
drop table commons_claims;
drop table commons_passages;
drop function if exists commons_vectors_setup();
alter table commons_sources drop column keeps_text;
delete from org_facts f where f.source_kind = 'web'
  and not exists (select 1 from generation_runs r where r.id = f.run_id and r.status in ('queued', 'running', 'waiting'));
