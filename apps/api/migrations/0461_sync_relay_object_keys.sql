-- deploy: expand
alter table app_sync_vaults add column snapshot_key text;
alter table app_sync_ops add column object_key text;
