alter table organisation_exports add column left_files jsonb not null default '[]'::jsonb;
