
alter table commons_claims drop constraint commons_claims_status_check;
alter table commons_claims add constraint commons_claims_status_check
  check (status in ('pending', 'confirmed', 'human_confirmed', 'consensus', 'single_source', 'disputed', 'rejected', 'expired'));
alter table commons_claims
  add column origin text not null default 'source' check (origin in ('source', 'recall')),
  add column time_sensitive boolean;
create table commons_claim_votes (
  claim_id   uuid not null references commons_claims (id) on delete cascade,
  voter      text not null,
  model      text not null,
  question   text not null,
  answer     text not null,
  verdict    text not null check (verdict in ('agrees', 'differs', 'unsure')),
  created_at timestamptz not null default now(),
  primary key (claim_id, voter)
);
