create table organisation_signups (
  id            uuid primary key default gen_random_uuid(),
  token_hash    text not null unique,
  email         text not null check (length(email) between 3 and 320),
  request       jsonb not null check (jsonb_typeof(request) = 'object'),
  password_hash text,
  beta_code     text,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '24 hours'
);
create index organisation_signups_expires on organisation_signups (expires_at);

grant select, insert, delete on organisation_signups to academy_app;
