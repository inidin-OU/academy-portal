-- deploy: expand (ADR 0493, step K4b)
create table if not exists lab_node_environment_images (
  node_id      uuid not null,
  hash         text not null references lab_environment_images (hash) on delete cascade,
  status       text not null check (status in ('building', 'ready', 'failed')),
  started_at   timestamptz not null default now(),
  lease_until  timestamptz,
  finished_at  timestamptz,
  log          text check (log is null or length(log) <= 16000),
  primary key (node_id, hash)
);

grant select, insert, update, delete on lab_node_environment_images to academy_app;
