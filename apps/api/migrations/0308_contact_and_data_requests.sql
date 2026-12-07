create table contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null check (email = lower(email)),
  topic text not null,
  message text not null,
  created_at timestamptz not null default now(),
  confirmation_sent_at timestamptz,
  notification_sent_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  claimed_until timestamptz,
  delivery_attempts integer not null default 0
);
create index contact_messages_email_created on contact_messages(email, created_at desc);
create index contact_messages_delivery on contact_messages(next_attempt_at)
  where confirmation_sent_at is null or notification_sent_at is null;
create index contact_messages_created on contact_messages(created_at);
revoke all on contact_messages from academy_app;
create table data_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null check (email = lower(email)),
  kind text not null,
  details text not null default '',
  gpc boolean not null default false,
  token_hash text unique,
  created_at timestamptz not null default now(),
  verification_sent_at timestamptz,
  confirmed_at timestamptz,
  accounts integer,
  notification_sent_at timestamptz,
  receipt_sent_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  claimed_until timestamptz,
  delivery_attempts integer not null default 0
);
create index data_requests_email_created on data_requests(email, created_at desc);
create index data_requests_delivery on data_requests(next_attempt_at)
  where verification_sent_at is null or (confirmed_at is not null and (notification_sent_at is null or receipt_sent_at is null));
create index data_requests_created on data_requests(created_at);
revoke all on data_requests from academy_app;
