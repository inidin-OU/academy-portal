-- deploy: expand
alter table maintenance_notices drop constraint maintenance_notices_kind_check;
alter table maintenance_notices add constraint maintenance_notices_kind_check
  check (kind in ('announced', 'changed', 'cancelled', 'live_affected'));
