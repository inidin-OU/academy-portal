
alter table platform_content_credentials_settings
  add column samples_requested_at timestamptz,
  add column samples_made_at      timestamptz,
  add column samples_error        text;

create table platform_content_credentials_samples (
  format        text primary key check (format in ('png', 'jpeg', 'mp4', 'mp3', 'wav', 'pdf')),
  media_type    text not null,
  data          bytea,
  bytes         integer not null default 0,
  outcome       text,
  state         text,
  signer        text,
  says_ai       boolean,
  time_stamped  boolean,
  version       text,
  error         text,
  made_at       timestamptz not null default now()
);
revoke all on platform_content_credentials_samples from academy_app;

do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select on platform_content_credentials_samples to academy_admin_core;
  end if;
end $$;
