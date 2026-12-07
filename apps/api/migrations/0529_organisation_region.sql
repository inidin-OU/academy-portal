-- deploy: expand (ADR 0514)
alter table organisation_profiles add column region text check (region ~ '^[A-Z]{2}$');
