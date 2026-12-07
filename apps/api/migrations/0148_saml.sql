alter table sso_connections drop constraint sso_connections_provider_check;
alter table sso_connections add constraint sso_connections_provider_check
  check (provider in ('microsoft','google','oidc','saml'));
alter table sso_connections add column saml_config jsonb;
alter table sso_connections add column revision integer not null default 0;
alter table sso_connections add constraint saml_configuration
  check ((provider = 'saml') = (saml_config is not null));
create function revision_sso_connection() returns trigger language plpgsql as $$
begin new.revision := old.revision + 1; return new; end $$;
create trigger revision_sso_connection before update on sso_connections
  for each row execute function revision_sso_connection();
