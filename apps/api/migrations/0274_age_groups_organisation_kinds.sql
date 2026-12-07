
create table organisation_kinds (
  kind text primary key check (kind ~ '^[a-z_]{2,30}$'),
  creatable boolean not null default false,
  sort int not null
);
insert into organisation_kinds (kind, creatable, sort) values
  ('business', true, 10), ('university', false, 20), ('nonprofit', false, 30), ('school', false, 40), ('kindergarten', false, 50);

alter table tenants add column kind text not null default 'business' references organisation_kinds (kind);

create table age_groups (
  key text primary key check (key ~ '^[a-z0-9_]{2,20}$'),
  min_age int not null check (min_age >= 0),
  max_age int check (max_age is null or max_age >= min_age),
  minor boolean not null,
  sort int not null unique
);
insert into age_groups (key, min_age, max_age, minor, sort) values
  ('under_6', 0, 5, true, 10), ('6_9', 6, 9, true, 20), ('10_13', 10, 13, true, 30),
  ('14_15', 14, 15, true, 40), ('16_17', 16, 17, true, 50), ('18_plus', 18, null, false, 60);
create table organisation_kind_age_groups (
  kind text not null check (kind = 'platform' or kind in ('business', 'university', 'nonprofit', 'school', 'kindergarten')),
  age_group text not null references age_groups (key),
  primary key (kind, age_group)
);
insert into organisation_kind_age_groups (kind, age_group) values
  ('platform', '18_plus'), ('business', '14_15'), ('business', '16_17'), ('business', '18_plus');
create table engagement_kinds (
  key text primary key check (key ~ '^[a-z_]{2,30}$'),
  min_age int not null,
  kinds text[] not null,
  sort int not null unique
);
insert into engagement_kinds (key, min_age, kinds, sort) values
  ('employee', 15, '{business}', 10),
  ('apprentice', 14, '{business}', 20),
  ('dual_student', 16, '{business}', 30),
  ('working_student', 16, '{business}', 40),
  ('intern', 15, '{business}', 50),
  ('pupil_internship', 14, '{business}', 60),
  ('trainee', 18, '{business}', 70),
  ('temporary', 15, '{business}', 80),
  ('external', 18, '{business}', 90),
  ('manager', 18, '{business}', 100),
  ('other', 15, '{business}', 110);
create table account_age_status (
  id uuid primary key default gen_random_uuid(),
  account_id uuid unique references accounts (id) on delete cascade,
  user_id uuid unique references users (id) on delete cascade,
  self_group text references age_groups (key),
  self_at timestamptz,
  org_group text references age_groups (key),
  org_by uuid,
  org_at timestamptz,
  org_source text check (org_source in ('organisation', 'import', 'sso')),
  engagement text references engagement_kinds (key),
  engagement_source text check (engagement_source in ('self', 'organisation', 'import', 'sso')),
  engagement_at timestamptz,
  policy_version int not null default 1,
  updated_at timestamptz not null default now(),
  check ((account_id is null) <> (user_id is null))
);

grant select on organisation_kinds, age_groups, organisation_kind_age_groups, engagement_kinds to academy_app;
grant select, insert, update, delete on account_age_status to academy_app;
