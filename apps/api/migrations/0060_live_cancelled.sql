
alter table live_sessions drop constraint live_sessions_status_check;
alter table live_sessions add constraint live_sessions_status_check check (status in ('scheduled', 'live', 'ended', 'cancelled'));
alter table live_sessions add column cancelled_at timestamptz;
