
alter table sso_connections
  add column directory_key text,
  add column directory_account text,
  add column directory_admin text;

alter table teams drop constraint teams_source_check;
alter table teams add constraint teams_source_check check (source in ('manual', 'entra', 'google', 'scim'));
alter table teams drop constraint teams_entra_group;
alter table teams add constraint teams_directory_group check (source not in ('entra', 'google') or external_id is not null);
