create table beta_access_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null check (email = lower(email)),
  organisation text not null default '',
  message text not null default '',
  created_at timestamptz not null default now(),
  confirmation_sent_at timestamptz,
  notification_sent_at timestamptz,
  notified_emails text[] not null default '{}',
  next_attempt_at timestamptz not null default now(),
  claimed_until timestamptz,
  delivery_attempts integer not null default 0
);
create index beta_access_email_created on beta_access_requests(email, created_at desc);
create index beta_access_delivery on beta_access_requests(next_attempt_at)
  where confirmation_sent_at is null or notification_sent_at is null;
create index beta_access_created on beta_access_requests(created_at);
revoke all on beta_access_requests from academy_app;
