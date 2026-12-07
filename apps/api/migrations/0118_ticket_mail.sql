create table support_ticket_mail_tokens (
  token       text primary key,
  ticket_id   uuid not null references support_tickets (id) on delete cascade,
  account_id  uuid references accounts (id) on delete cascade,
  user_id     uuid references users (id) on delete cascade,
  side        text not null check (side in ('reporter', 'organisation', 'platform')),
  email       text not null,
  created_at  timestamptz not null default now(),
  unique (ticket_id, side, email)
);
create table platform_mail_relay (
  id            boolean primary key default true check (id),
  host          text not null,
  port          int not null check (port between 1 and 65535),
  username      text not null,
  password      bytea not null,
  from_address  text not null,
  from_name     text not null,
  enabled       boolean not null default false,
  updated_by    uuid references accounts (id) on delete set null,
  updated_at    timestamptz not null default now()
);
