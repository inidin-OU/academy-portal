alter table hr_connections drop constraint hr_connections_kind_check;
alter table hr_connections add constraint hr_connections_kind_check check (kind in ('personio', 'frappe', 'orangehrm', 'odoo', 'horilla', 'file', 'rest'));
alter table hr_connections add column rest_settings jsonb;
alter table hr_connections add constraint hr_connections_rest_settings check ((kind = 'rest') = (rest_settings is not null));
