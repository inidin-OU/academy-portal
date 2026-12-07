
create table platform_content_credentials (
  id           boolean primary key default true check (id),
  cert_chain   text not null,
  private_key  bytea not null,
  alg          text not null check (alg in ('es256', 'es384', 'es512', 'ps256', 'ps384', 'ps512', 'ed25519')),
  subject      text not null,
  issuer       text not null,
  not_before   timestamptz not null,
  not_after    timestamptz not null,
  fingerprint  text not null,
  updated_at   timestamptz not null default now(),
  loaded_for   timestamptz,
  loaded_at    timestamptz,
  load_error   text
);
revoke all on platform_content_credentials from academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, update, delete on platform_content_credentials to academy_admin_core;
  end if;
end $$;
