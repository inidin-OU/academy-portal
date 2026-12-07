
create table content_credentials_log (
  id              bigint generated always as identity primary key,
  at              timestamptz not null default now(),
  kind            text not null,
  generator       text not null,
  media_type      text,
  bytes           bigint not null,
  came_state      text check (came_state in ('none', 'trusted', 'unrecognised', 'invalid')),
  came_signer     text,
  came_ai         boolean,
  outcome         text not null check (outcome in ('ours', 'provider', 'provider-unrecognised', 'provider-invalid', 'unchecked', 'none', 'refused')),
  reason          text,
  mode            text not null,
  key_source      text not null
);
create index content_credentials_log_at on content_credentials_log (at desc);
revoke all on content_credentials_log from academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select on content_credentials_log to academy_admin_core;
  end if;
end $$;
