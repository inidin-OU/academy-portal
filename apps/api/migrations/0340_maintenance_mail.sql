alter table maintenance_windows add column changed_at timestamptz;

alter table platform_operator
  add column time_zone text not null default 'UTC' check (time_zone ~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+){0,2}$');
