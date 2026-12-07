
alter table platform_admins drop constraint if exists platform_admins_role_check;
alter table platform_admins add constraint platform_admins_role_check check (role in ('admin', 'support', 'auditor', 'reviewer'));
create table commons_run_claims (
  run_id    uuid not null references generation_runs (id) on delete cascade,
  claim_id  uuid not null references commons_claims (id) on delete cascade,
  reused    boolean not null default false,
  primary key (run_id, claim_id)
);
create index commons_run_claims_claim_idx on commons_run_claims (claim_id);
