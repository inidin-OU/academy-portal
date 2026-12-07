alter table hr_connections drop constraint hr_connections_kind_check;
alter table hr_connections add constraint hr_connections_kind_check check (kind in ('personio', 'frappe', 'orangehrm', 'odoo', 'horilla', 'file', 'rest', 'connector', 'factorial', 'hibob', 'workday', 'successfactors'));
