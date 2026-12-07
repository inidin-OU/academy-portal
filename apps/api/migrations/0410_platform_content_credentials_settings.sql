
create table platform_content_credentials_settings (
  id                      boolean primary key default true check (id),
  mode                    text not null default 'test' check (mode in ('test', 'production', 'off')),
  key_source              text not null default 'server' check (key_source in ('server', 'okms')),
  okms_endpoint           text,
  okms_id                 text,
  okms_key_id             text,
  okms_client_cert        text,
  okms_client_key         bytea,
  cert_chain              text,
  cert_is_test            boolean not null default false,
  tsa_url                 text,
  tsa_header              bytea,
  compress                boolean not null default true,
  updated_at              timestamptz not null default now(),
  check ((key_source = 'okms') = (okms_endpoint is not null and okms_id is not null and okms_key_id is not null and okms_client_cert is not null and okms_client_key is not null)),
  csr_requested_at        timestamptz,
  csr_subject             jsonb,
  csr_pem                 text,
  csr_made_at             timestamptz,
  csr_error               text,
  test_chain_requested_at timestamptz,
  test_chain_error        text,
  loaded_for              timestamptz,
  loaded_at               timestamptz,
  load_error              text,
  key_protection          text,
  cert_subject            text,
  cert_issuer             text,
  cert_not_after          timestamptz,
  time_stamps_missed      integer not null default 0,
  status_at               timestamptz
);
revoke all on platform_content_credentials_settings from academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, update, delete on platform_content_credentials_settings to academy_admin_core;
  end if;
end $$;
drop table if exists platform_content_credentials;
