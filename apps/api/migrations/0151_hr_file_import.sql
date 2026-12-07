alter table hr_connections drop constraint hr_connections_kind_check;
alter table hr_connections add constraint hr_connections_kind_check check (kind in ('personio', 'frappe', 'orangehrm', 'odoo', 'horilla', 'file'));
alter table hr_connections add column file_settings jsonb;
alter table hr_connections add constraint hr_connections_file_settings check ((kind = 'file') = (file_settings is not null));
