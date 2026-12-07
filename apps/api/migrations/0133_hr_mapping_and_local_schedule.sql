alter table hr_connections add column field_mappings jsonb not null default '{}';
alter table hr_connections add column sync_time_zone text not null default 'UTC';
alter table hr_connections add column last_sync_day date;
update hr_connections set last_sync_day = (last_success_at at time zone sync_time_zone)::date where last_success_at is not null;
update hr_connections set owned_fields = array_remove(owned_fields, 'employeeNumber');
alter table hr_connections alter column owned_fields set default '{jobTitle,department,location,entryDate,managerId}';
