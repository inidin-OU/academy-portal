-- deploy: expand (a new column nothing reads before this release; ADR 0667)
alter table kit_jobs add column request_id text check (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,63}$');
