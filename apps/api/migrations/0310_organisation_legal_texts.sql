alter table organisation_profiles add column legal jsonb not null default '{}' check (jsonb_typeof(legal) = 'object');
