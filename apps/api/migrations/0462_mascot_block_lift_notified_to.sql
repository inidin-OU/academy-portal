-- deploy: expand (a column with a default)

alter table tenant_mascot_blocks add column lift_notified_to uuid[] not null default '{}';
