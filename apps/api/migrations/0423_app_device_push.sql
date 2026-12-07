
create table app_device_push (
  device_id     uuid primary key references app_devices (id) on delete cascade,
  endpoint      text not null check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh        text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth          text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  last_sent_at  timestamptz,
  failures      int not null default 0 check (failures >= 0)
);
create table app_push_vapid (
  id          boolean primary key default true check (id),
  private_key bytea not null,
  public_key  text not null check (public_key ~ '^[A-Za-z0-9_-]{87}$'),
  created_at  timestamptz not null default now()
);

grant select, insert, update, delete on app_device_push to academy_app;
grant select, insert on app_push_vapid to academy_app;
