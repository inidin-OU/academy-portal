
create table tenant_mascot_blocks (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  part             text not null check (part in ('set', 'slot', 'speech')),
  key              text not null default '' check ((part = 'set') = (key = '') and (key = '' or key ~ '^[a-z][a-z0-9.-]{0,60}$')),
  facts            text not null check (length(facts) between 10 and 3000),
  ground           text not null check (ground in ('law', 'terms')),
  rule             text not null check (length(rule) between 3 and 500),
  statement_id     uuid references statements_of_reasons (id) on delete set null,
  name             text not null check (length(name) between 1 and 60),
  version          text check (version is null or version ~ '^[a-z0-9]{1,24}$'),
  blocked_by       text not null check (length(blocked_by) between 3 and 320),
  blocked_at       timestamptz not null default now(),
  lifted_by        text check (lifted_by is null or length(lifted_by) between 3 and 320),
  lifted_at        timestamptz,
  lift_note        text check (lift_note is null or length(lift_note) between 1 and 2000),
  lift_notified_at timestamptz,
  lift_mail_attempts int not null default 0,
  check ((lifted_at is null) = (lifted_by is null)),
  check (lifted_at is not null or lift_note is null),
  check (lifted_at is null or lifted_at >= blocked_at)
);
create unique index tenant_mascot_blocks_in_force_idx on tenant_mascot_blocks (tenant_id, part, key) where lifted_at is null;
create index tenant_mascot_blocks_tenant_idx on tenant_mascot_blocks (tenant_id, blocked_at desc);
create index tenant_mascot_blocks_lift_unsent_idx on tenant_mascot_blocks (lifted_at) where lifted_at is not null and lift_notified_at is null;
alter table tenant_mascot_blocks enable row level security;
create policy tenant_isolation on tenant_mascot_blocks
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select on tenant_mascot_blocks to academy_app;
