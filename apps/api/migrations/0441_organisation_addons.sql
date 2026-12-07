create table organisation_addons (
  key text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  kind text not null check (kind in ('recurring', 'one_time', 'on_request')),
  position integer not null default 0,
  monthly_cents integer check (monthly_cents >= 0),
  yearly_cents integer check (yearly_cents >= 0),
  once_cents integer check (once_cents >= 0),
  currency text not null default 'eur' check (currency ~ '^[a-z]{3}$'),
  effect jsonb not null default '{}'::jsonb,
  plans text[] not null default '{pro,business,enterprise}',
  max_quantity integer not null default 1 check (max_quantity between 1 and 1000),
  cost_cents integer not null default 0 check (cost_cents >= 0),
  published boolean not null default false,
  updated_by uuid references accounts (id) on delete set null,
  updated_at timestamptz not null default now(),
  check (kind <> 'recurring' or monthly_cents is not null),
  check (kind <> 'one_time' or once_cents is not null)
);
insert into organisation_addons (key, kind, position, monthly_cents, yearly_cents, once_cents, effect, plans, max_quantity, cost_cents) values
  ('lab_node',              'recurring',  1, 0, 0, null, '{}',                   '{business,enterprise}',          5,   0),
  ('storage_100gb',         'recurring',  2,  0,  0, null, '{"mediaGb":0}',     '{pro,business,enterprise}',     20,    0),
  ('factory_runs_25',       'one_time',   3,  null,   null,  0, '{"factoryRuns":0}',  '{free,pro,business,enterprise}', 20,  0),
  ('onboarding_team',       'one_time',   4,  null,   null, 0, '{}',                   '{pro}',                          1, 0),
  ('onboarding_business',   'one_time',   5,  null,   null, 0, '{}',                  '{business}',                     1, 0),
  ('onboarding_enterprise', 'on_request', 6,  null,   null,  null, '{}',                   '{enterprise}',                   1,      0),
  ('consulting_hour',       'on_request', 7,  null,   null, 0, '{}',                   '{free,pro,business,enterprise}', 1,   0),
  ('subject_review_hour',   'on_request', 8,  null,   null,  0, '{}',                   '{free,pro,business,enterprise}', 1,   0);
alter table organisation_plans add column addons jsonb not null default '{}'::jsonb;
alter table organisation_subscriptions
  add column pending_change jsonb,
  add column schedule_id text;
