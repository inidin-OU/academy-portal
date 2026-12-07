
create table community_settings (
  id          boolean primary key default true check (id),
  enabled     boolean not null default false,
  alert_ticket_id uuid references support_tickets (id) on delete set null,
  updated_by  uuid references accounts (id) on delete set null,
  updated_at  timestamptz not null default now()
);
create table community_identities (
  account_id        uuid primary key,
  external_id       text not null unique,
  email             text not null,
  username          text not null,
  discourse_user_id integer,
  first_login_at    timestamptz not null default now(),
  last_login_at     timestamptz not null default now(),
  deleted_at        timestamptz
);
create unique index community_identities_email_idx on community_identities (email) where deleted_at is null;
create table community_moderators (
  account_id uuid primary key references accounts (id) on delete cascade,
  granted_by uuid references accounts (id) on delete set null,
  granted_at timestamptz not null default now()
);
create table community_blocks (
  account_id uuid primary key references accounts (id) on delete cascade,
  reason     text not null,
  blocked_by uuid references accounts (id) on delete set null,
  blocked_at timestamptz not null default now()
);
create table community_jobs (
  id         bigserial primary key,
  account_id uuid not null,
  action     text not null check (action in ('sync', 'logout', 'suspend', 'unsuspend', 'delete')),
  state      text not null default 'queued' check (state in ('queued', 'done', 'failed')),
  attempts   integer not null default 0,
  next_at    timestamptz not null default now(),
  error      text,
  created_at timestamptz not null default now(),
  done_at    timestamptz
);
create index community_jobs_due_idx on community_jobs (next_at) where state = 'queued';
create index community_jobs_failed_idx on community_jobs (created_at) where state = 'failed';
create function community_account_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare a uuid := coalesce(new.id, old.id);
begin
  if not exists (select 1 from community_identities where account_id = a and deleted_at is null) then return null; end if;
  if tg_op = 'DELETE' then
    insert into community_jobs (account_id, action) values (a, 'delete');
    return null;
  end if;
  if new.email is distinct from old.email or new.name is distinct from old.name then
    insert into community_jobs (account_id, action) values (a, 'sync');
  end if;
  if new.password_hash is distinct from old.password_hash then
    insert into community_jobs (account_id, action) values (a, 'logout');
  end if;
  return null;
end
$$;
create trigger community_account_changed after update of email, name, password_hash or delete on accounts
  for each row execute function community_account_changed();
create function community_trainer_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare a uuid := coalesce(new.account_id, old.account_id);
begin
  if exists (select 1 from community_identities where account_id = a and deleted_at is null)
    and exists (select 1 from accounts where id = a) then
    insert into community_jobs (account_id, action) values (a, 'sync');
  end if;
  return null;
end
$$;
create trigger community_trainer_changed after insert or delete on creative_trainers
  for each row execute function community_trainer_changed();
