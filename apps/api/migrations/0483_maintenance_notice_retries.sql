-- deploy: expand
alter table maintenance_notices add column attempts smallint not null default 0;
alter table maintenance_notices add column tried_at timestamptz;
update maintenance_notices set attempts = 1 where sent_at is null and error is not null;
