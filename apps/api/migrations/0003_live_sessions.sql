
create table live_sessions (
  id                           uuid primary key default gen_random_uuid(),
  tenant_id                    uuid not null references tenants (id) on delete cascade,
  course_id                    uuid references courses (id) on delete set null,
  title                        text not null,
  description                  text not null default '',
  status                       text not null default 'scheduled' check (status in ('scheduled', 'live', 'ended')),
  scheduled_start              timestamptz not null,
  started_at                   timestamptz,
  ended_at                     timestamptz,
  host_id                      uuid not null references users (id),
  breakouts_open               boolean not null default false,
  recording_video_asset_id     uuid references video_assets (id) on delete set null,
  recording_learning_object_id uuid references learning_objects (id) on delete set null,
  created_at                   timestamptz not null default now()
);
create index live_sessions_tenant_start_idx on live_sessions (tenant_id, scheduled_start);

create table live_participants (
  tenant_id      uuid not null references tenants (id) on delete cascade,
  session_id     uuid not null references live_sessions (id) on delete cascade,
  user_id        uuid not null references users (id) on delete cascade,
  role           text not null default 'attendee' check (role in ('host', 'presenter', 'attendee')),
  on_stage       boolean not null default false,
  hand_raised    boolean not null default false,
  breakout_room  int,
  joined_at      timestamptz not null default now(),
  primary key (session_id, user_id)
);

create table live_polls (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references tenants (id) on delete cascade,
  session_id         uuid not null references live_sessions (id) on delete cascade,
  question           text not null,
  options            jsonb not null,  -- [{ "id": "...", "text": "..." }]
  correct_option_id  text,
  status             text not null default 'open' check (status in ('open', 'closed')),
  created_at         timestamptz not null default now(),
  closed_at          timestamptz
);

create table live_poll_votes (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  poll_id     uuid not null references live_polls (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  option_id   text not null,
  voted_at    timestamptz not null default now(),
  primary key (poll_id, user_id)
);

create table live_questions (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  session_id   uuid not null references live_sessions (id) on delete cascade,
  author_id    uuid not null references users (id) on delete cascade,
  text         text not null,
  status       text not null default 'open' check (status in ('open', 'answered', 'dismissed')),
  answer       text,
  created_at   timestamptz not null default now()
);

create table live_question_votes (
  tenant_id    uuid not null references tenants (id) on delete cascade,
  question_id  uuid not null references live_questions (id) on delete cascade,
  user_id      uuid not null references users (id) on delete cascade,
  primary key (question_id, user_id)
);

create table live_chat_messages (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  session_id  uuid not null references live_sessions (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  text        text not null,
  created_at  timestamptz not null default now()
);
create index live_chat_session_idx on live_chat_messages (session_id, created_at);

do $$
declare t text;
begin
  foreach t in array array['live_sessions', 'live_participants', 'live_polls', 'live_poll_votes',
                           'live_questions', 'live_question_votes', 'live_chat_messages'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
