alter table hr_connections drop constraint hr_connections_kind_check;
alter table hr_connections add constraint hr_connections_kind_check check (kind in ('personio', 'frappe', 'orangehrm', 'odoo', 'horilla', 'file', 'rest', 'connector'));
alter table hr_connections add column connector_id uuid references knowledge_connectors (id) on delete set null;
create index hr_connections_connector on hr_connections (connector_id) where connector_id is not null;
alter table knowledge_connectors add column for_people boolean not null default false;
