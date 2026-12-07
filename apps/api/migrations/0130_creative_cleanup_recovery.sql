create or replace function creative_queue_asset_cleanup() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  insert into creative_asset_cleanup(object_key,bytes,retry_at)
    values(old.object_key,coalesce(old.bytes,old.reserved_bytes),
      case when old.state='pending' then greatest(now(),old.created_at+interval '10 minutes') else now() end)
    on conflict(object_key) do update set bytes=greatest(creative_asset_cleanup.bytes,excluded.bytes),
      retry_at=greatest(creative_asset_cleanup.retry_at,excluded.retry_at);
  return old;
end $$;
