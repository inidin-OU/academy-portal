
alter table live_sessions add column recording_mode text not null default 'manual'
  check (recording_mode in ('auto', 'manual', 'off'));
alter table live_sessions add column recording_started_at timestamptz;
