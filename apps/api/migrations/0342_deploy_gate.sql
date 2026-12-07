alter table platform_operator add column deploy_gate boolean not null default false;

create table portal_deploys (
  id           uuid primary key default gen_random_uuid(),
  commit       text not null check (commit ~ '^[0-9a-f]{40}$'),
  subject      text check (length(subject) <= 500),
  requested_at timestamptz not null default now(),
  status       text not null default 'waiting' check (status in ('waiting', 'deployed')),
  deployed_at  timestamptz,
  deployed_commit text check (deployed_commit ~ '^[0-9a-f]{40}$'),
  check ((status = 'deployed') = (deployed_at is not null))
);
create index portal_deploys_waiting_idx on portal_deploys (requested_at) where status = 'waiting';
