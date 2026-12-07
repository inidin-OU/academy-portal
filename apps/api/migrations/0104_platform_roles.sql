alter table platform_admins
  add column role text not null default 'admin' check (role in ('admin', 'support', 'auditor'));
create table server_samples (
  node        text primary key,
  sampled_at  timestamptz not null default now(),
  data        jsonb not null
);
