create table platform_jobs (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind ~ '^[a-z][a-z_]{1,62}$'),
  payload       jsonb not null default '{}' check (jsonb_typeof(payload) = 'object'),
  blob          bytea check (octet_length(blob) <= 5 * 1024 * 1024),
  requested_by  text not null check (length(requested_by) between 3 and 320),
  status        text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  result        jsonb,
  error         text,
  error_detail  text,
  locked_until  timestamptz,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz,
  check ((status = 'failed') = (error is not null))
);
create index platform_jobs_due_idx on platform_jobs (created_at) where status in ('queued', 'running');
create index platform_jobs_finished_idx on platform_jobs (finished_at) where finished_at is not null;
create function platform_jobs_notify() returns trigger language plpgsql as $$
begin
  perform pg_notify('platform_jobs', new.id::text);
  return new;
end $$;
create trigger platform_jobs_notify after insert on platform_jobs for each row execute function platform_jobs_notify();
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin') then
    grant select, insert on platform_jobs to academy_admin;
  end if;
end $$;
