create table search_connections (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid references tenants (id) on delete cascade,
  vendor              text not null check (vendor in ('mojeek', 'brave')),
  name                text not null check (length(name) between 1 and 80),
  api_key             text not null,
  key_hint            text,
  position            smallint not null default 0,
  price_per_1000      numeric(10, 4) check (price_per_1000 is null or price_per_1000 >= 0),
  monthly_budget_eur  numeric(10, 2) check (monthly_budget_eur is null or monthly_budget_eur >= 0),
  checked_at          timestamptz,
  check_error         text,
  updated_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index search_connections_scope_idx on search_connections (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), position);
create table commons_topics (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) between 3 and 200),
  language    text not null default 'de' check (language in ('de', 'en', 'fr', 'es', 'it')),
  domain      text not null default 'general' check (domain in ('law', 'tax', 'health', 'security', 'standards', 'product', 'tech', 'science', 'business', 'general')),
  notes       text,
  created_by  uuid,
  created_at  timestamptz not null default now()
);

create table generation_runs (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('prefill', 'course')),
  topic_id       uuid references commons_topics (id) on delete set null,
  title          text not null,
  status         text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
  stage          text,
  state          jsonb not null default '{}'::jsonb,
  config         jsonb not null default '{}'::jsonb,
  config_version integer not null default 1,
  cost_cap_eur   numeric(10, 2),
  cost_eur       numeric(12, 6) not null default 0,
  error          text,
  attempts       integer not null default 0,
  locked_until   timestamptz,
  run_after      timestamptz not null default now(),
  started_at     timestamptz,
  finished_at    timestamptz,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index generation_runs_queue_idx on generation_runs (run_after) where status in ('queued', 'running');
create table generation_run_stages (
  run_id       uuid not null references generation_runs (id) on delete cascade,
  stage        text not null,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  calls        integer not null default 0,
  queries      integer not null default 0,
  pages        integer not null default 0,
  cost_eur     numeric(12, 6) not null default 0,
  detail       jsonb not null default '{}'::jsonb,
  primary key (run_id, stage)
);

create table search_usage (
  id             bigint generated always as identity primary key,
  connection_id  uuid references search_connections (id) on delete set null,
  run_id         uuid references generation_runs (id) on delete set null,
  queries        integer not null default 1,
  cost_eur       numeric(12, 6),
  created_at     timestamptz not null default now()
);
create index search_usage_connection_month_idx on search_usage (connection_id, created_at);
create table commons_sources (
  id            uuid primary key default gen_random_uuid(),
  url           text not null unique,
  title         text,
  publisher     text,
  trust         text not null check (trust in ('official', 'expert', 'general', 'low')),
  origin_group  text not null,
  license       text not null default 'unknown' check (license in ('public_domain', 'official_work', 'cc0', 'cc_by', 'cc_by_sa', 'open_docs', 'copyrighted', 'unknown')),
  tdm           text not null default 'unknown' check (tdm in ('allowed', 'reserved', 'unknown')),
  language      text,
  published_at  date,
  fetched_at    timestamptz,
  content_hash  text,
  status        text not null default 'ok' check (status in ('ok', 'blocked', 'failed')),
  error         text,
  keeps_text    boolean not null default false,
  created_at    timestamptz not null default now()
);
create index commons_sources_group_idx on commons_sources (origin_group);

create table commons_passages (
  id          uuid primary key default gen_random_uuid(),
  source_id   uuid not null references commons_sources (id) on delete cascade,
  seq         integer not null,
  heading     text,
  text        text,
  tsv         tsvector generated always as (to_tsvector('simple', coalesce(heading, '') || ' ' || coalesce(text, ''))) stored,
  created_at  timestamptz not null default now(),
  unique (source_id, seq)
);
create index commons_passages_tsv_idx on commons_passages using gin (tsv);
create table commons_claims (
  id           uuid primary key default gen_random_uuid(),
  text         text not null check (length(text) between 5 and 1000),
  normalized   text not null unique,
  language     text not null,
  domain       text not null default 'general',
  regulated    boolean not null default false,
  status       text not null default 'pending' check (status in ('pending', 'confirmed', 'human_confirmed', 'single_source', 'disputed', 'rejected', 'expired')),
  seals        jsonb not null default '{}'::jsonb,
  check_by     date,
  first_run_id uuid references generation_runs (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index commons_claims_status_idx on commons_claims (status);

create table commons_claim_topics (
  claim_id  uuid not null references commons_claims (id) on delete cascade,
  topic_id  uuid not null references commons_topics (id) on delete cascade,
  primary key (claim_id, topic_id)
);

create table commons_evidence (
  id             uuid primary key default gen_random_uuid(),
  claim_id       uuid not null references commons_claims (id) on delete cascade,
  source_id      uuid not null references commons_sources (id) on delete cascade,
  passage_id     uuid references commons_passages (id) on delete set null,
  stance         text not null check (stance in ('supports', 'contradicts', 'unclear')),
  excerpt        text check (excerpt is null or length(excerpt) <= 600),
  facts_match    boolean,
  checker        text not null,
  created_at     timestamptz not null default now(),
  unique (claim_id, source_id, checker)
);
create index commons_evidence_source_idx on commons_evidence (source_id);

create table commons_reviews (
  id           uuid primary key default gen_random_uuid(),
  claim_id     uuid not null references commons_claims (id) on delete cascade,
  reason       text not null check (reason in ('single_source', 'disputed', 'sample', 'report', 'expired')),
  priority     integer not null default 0,
  status       text not null default 'open' check (status in ('open', 'done')),
  decision     text check (decision in ('correct', 'wrong', 'unclear')),
  note         text,
  decided_by   uuid,
  decided_at   timestamptz,
  run_id       uuid references generation_runs (id) on delete set null,
  created_at   timestamptz not null default now()
);
create unique index commons_reviews_open_idx on commons_reviews (claim_id, reason) where status = 'open';
create or replace function commons_vectors_setup() returns text language plpgsql as $$
declare
  kind text;
begin
  if not exists (select 1 from pg_extension where extname = 'vector') then
    return null;
  end if;
  kind := case when exists (select 1 from pg_type where typname = 'halfvec') then 'halfvec' else 'vector' end;
  if not exists (select 1 from information_schema.columns where table_name = 'commons_passages' and column_name = 'embedding') then
    execute format('alter table commons_passages add column embedding %s(1024)', kind);
    execute format('create index commons_passages_embedding_idx on commons_passages using hnsw (embedding %s_cosine_ops)', kind);
  end if;
  if not exists (select 1 from information_schema.columns where table_name = 'commons_claims' and column_name = 'embedding') then
    execute format('alter table commons_claims add column embedding %s(1024)', kind);
    execute format('create index commons_claims_embedding_idx on commons_claims using hnsw (embedding %s_cosine_ops)', kind);
  end if;
  return (select format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'commons_passages'::regclass and attname = 'embedding');
end $$;
select commons_vectors_setup();
alter table ai_usage alter column tenant_id drop not null;
