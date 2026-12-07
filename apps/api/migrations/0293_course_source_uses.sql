create table course_source_uses (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references tenants (id) on delete cascade,
  course_id           uuid not null references courses (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  number              integer not null,
  basis               text not null check (basis in ('source', 'model', 'document')),
  source_id           uuid references commons_sources (id) on delete set null,
  url                 text,
  title               text,
  license             text,
  document_id         uuid references knowledge_documents (id) on delete set null,
  fact_id             uuid references org_facts (id) on delete set null,
  voters              text[] not null default '{}',
  content_hash        text,
  domain              text,
  status              text not null default 'ok' check (status in ('ok', 'review')),
  note                text,
  checked_at          timestamptz,
  next_check_at       timestamptz,
  run_id              uuid references generation_runs (id) on delete set null,
  created_at          timestamptz not null default now(),
  check (basis <> 'source' or url is not null)
);
create index course_source_uses_course_idx on course_source_uses (course_id);
create index course_source_uses_object_idx on course_source_uses (learning_object_id, number);
create index course_source_uses_source_idx on course_source_uses (source_id) where source_id is not null;
create index course_source_uses_due_idx on course_source_uses (next_check_at) where basis = 'model';
alter table course_source_uses enable row level security;
create policy tenant_isolation on course_source_uses
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, update on course_source_uses to academy_app;
create table commons_source_questions (
  source_id  uuid not null references commons_sources (id) on delete cascade,
  question   text not null,
  domain     text not null,
  language   text not null,
  tsv        tsvector generated always as (to_tsvector('simple', question)) stored,
  created_at timestamptz not null default now(),
  primary key (source_id, question)
);
create index commons_source_questions_tsv on commons_source_questions using gin (tsv);
alter table commons_sources add column use text not null default 'facts' check (use in ('facts', 'free', 'attribution', 'share_alike'));
update commons_sources set use = case
  when license in ('public_domain', 'official_work', 'cc0') then 'free'
  when license in ('cc_by', 'open_docs') then 'attribution'
  when license = 'cc_by_sa' then 'share_alike'
  else 'facts' end;
alter table commons_claims add column run_id uuid references generation_runs (id) on delete cascade;
alter table commons_claims drop constraint commons_claims_normalized_key;
create unique index commons_claims_stock_normalized on commons_claims (normalized) where run_id is null;
create unique index commons_claims_run_normalized on commons_claims (run_id, normalized) where run_id is not null;
alter table commons_passages add column run_id uuid references generation_runs (id) on delete cascade;
alter table commons_passages drop constraint commons_passages_source_id_seq_key;
create unique index commons_passages_stock on commons_passages (source_id, seq) where run_id is null;
create unique index commons_passages_run on commons_passages (run_id, source_id, seq) where run_id is not null;
create index commons_passages_run_idx on commons_passages (run_id) where run_id is not null;
insert into course_source_uses (tenant_id, course_id, learning_object_id, number, basis, source_id, url, title, license, content_hash, domain, status, note, checked_at)
select cc.tenant_id, cc.course_id, cc.learning_object_id, cc.number, 'source', s.id, s.url, s.title, s.license, s.content_hash, c.domain,
       case when c.status in ('confirmed', 'human_confirmed', 'consensus') and (c.valid_from is null or c.valid_from <= current_date)
                 and (c.valid_until is null or c.valid_until > current_date) then 'ok' else 'review' end,
       case when c.status in ('confirmed', 'human_confirmed', 'consensus') then null else 'carried over: the claim was ' || c.status end,
       now()
from course_claims cc
join commons_claims c on c.id = cc.claim_id
cross join lateral (
  select * from (
    select distinct on (src.id) src.id, src.url, src.title, src.license, src.content_hash,
           case src.trust when 'official' then 0 when 'expert' then 1 when 'general' then 2 else 3 end as rank
    from commons_evidence e join commons_sources src on src.id = e.source_id
    where e.claim_id = c.id and e.stance = 'supports' and e.checker not like 'second:%'
    order by src.id
  ) x order by x.rank, x.id limit 2
) s;
insert into course_source_uses (tenant_id, course_id, learning_object_id, number, basis, voters, domain, status, note, checked_at, next_check_at)
select cc.tenant_id, cc.course_id, cc.learning_object_id, cc.number, 'model',
       coalesce((select array_agg(v.voter order by v.created_at) from commons_claim_votes v where v.claim_id = c.id and v.verdict = 'agrees'), '{}'),
       c.domain,
       case when c.status = 'consensus' and (c.valid_until is null or c.valid_until > current_date) then 'ok' else 'review' end,
       case when c.status = 'consensus' then null else 'carried over without a source: the claim was ' || c.status end,
       coalesce((select max(v.created_at) from commons_claim_votes v where v.claim_id = c.id), c.updated_at),
       coalesce(c.check_by::timestamptz, now() + interval '180 days')
from course_claims cc
join commons_claims c on c.id = cc.claim_id
where c.status = 'consensus'
   or not exists (select 1 from commons_evidence e where e.claim_id = c.id and e.stance = 'supports' and e.checker not like 'second:%');
insert into course_source_uses (tenant_id, course_id, learning_object_id, number, basis, url, title, document_id, fact_id, domain, status, note, checked_at)
select cf.tenant_id, cf.course_id, cf.learning_object_id, cf.number,
       case when f.source_kind = 'document' then 'document' else 'source' end,
       case when f.source_kind = 'web' then coalesce(f.url, '') else f.url end,
       f.title, f.document_id, f.fact_id_keep, f.domain,
       case when f.status = 'rejected' then 'review' else 'ok' end,
       case when f.status = 'rejected' then 'carried over: a trainer rejected the fact' end,
       now()
from course_facts cf
join (select o.*, case when o.source_kind = 'document' then o.id end as fact_id_keep from org_facts o) f on f.id = cf.fact_id;
