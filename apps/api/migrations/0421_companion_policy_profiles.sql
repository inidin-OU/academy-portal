
create table companion_policy_profiles (
  audience         text primary key check (audience in ('adult', 'org-adult', 'org-minor', 'school')),
  profile_id       text not null check (profile_id ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  version          int not null check (version >= 1),
  document         jsonb not null check (jsonb_typeof(document) = 'object'),
  legal_basis_ref  text not null check (length(legal_basis_ref) between 1 and 300),
  valid_from       date not null,
  published_at     timestamptz,
  updated_by       uuid references accounts (id) on delete set null,
  updated_at       timestamptz not null default now()
);

grant select on companion_policy_profiles to academy_app;

do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, update, delete on companion_policy_profiles to academy_admin_core;
  end if;
end $$;
