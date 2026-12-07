
alter table live_sessions alter column recording_mode set default 'off';

alter table tenants add column live_recording_keep_days integer not null default 90
  check (live_recording_keep_days between 1 and 3650);
grant update (live_recording_keep_days) on tenants to academy_app;

alter table live_sessions
  add column recording_scope text not null default 'consenting' check (recording_scope in ('consenting', 'presenters')),
  add column recording_keep_days integer check (recording_keep_days between 1 and 3650),
  add column recording_ran_at timestamptz,
  add column recording_hidden_at timestamptz,
  add column recording_expired_at timestamptz;
update live_sessions set recording_ran_at = recording_started_at where recording_started_at is not null;
update live_sessions s set recording_keep_days = t.live_recording_keep_days
from tenants t
where t.id = s.tenant_id and s.status in ('scheduled', 'live') and s.recording_mode <> 'off'
  and s.recording_video_asset_id is null and s.recording_started_at is null;
create table live_recording_consents (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  session_id    uuid not null references live_sessions (id) on delete cascade,
  user_id       uuid not null references users (id) on delete cascade,
  decision      text not null check (decision in ('agreed', 'declined')),
  text_version  text not null,
  text_hash     text not null,
  keep_days     integer,
  scope         text not null check (scope in ('consenting', 'presenters')),
  locale        text,
  decided_at    timestamptz not null default now(),
  in_recording  boolean not null default false,
  ended_at      timestamptz
);
create unique index live_recording_consents_current_idx on live_recording_consents (session_id, user_id) where ended_at is null;
create index live_recording_consents_user_idx on live_recording_consents (user_id, decided_at desc);
alter table live_recording_consents enable row level security;
create policy tenant_isolation on live_recording_consents
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on live_recording_consents to academy_app;
