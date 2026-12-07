-- deploy: expand (a trigger, and rows of disconnected devices no code reads any more)

create function app_device_push_forget() returns trigger language plpgsql as $$
begin
  delete from app_device_push where device_id = new.id;
  return new;
end $$;

create trigger app_devices_push_forget
  after update of revoked_at on app_devices
  for each row when (old.revoked_at is null and new.revoked_at is not null)
  execute function app_device_push_forget();
delete from app_device_push p using app_devices d where d.id = p.device_id and d.revoked_at is not null;
