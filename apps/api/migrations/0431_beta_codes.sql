
create table beta_codes (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[2-9A-HJKMNP-TV-Z]{12}$'),
  note        text check (length(note) <= 200),
  created_at  timestamptz not null default now(),
  used_at     timestamptz,
  used_for    text check (used_for in ('student', 'organisation')),
  account_id  uuid references accounts (id) on delete set null,
  tenant_id   uuid references tenants (id) on delete set null,
  check ((used_at is null) = (used_for is null))
);
create index beta_codes_open_idx on beta_codes (created_at desc) where used_at is null;
grant select, update on beta_codes to academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, update, delete on beta_codes to academy_admin_core;
  end if;
end $$;
