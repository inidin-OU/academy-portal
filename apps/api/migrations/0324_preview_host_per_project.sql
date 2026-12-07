alter table lab_sessions drop constraint if exists lab_sessions_preview_host_key;
create unique index if not exists lab_sessions_preview_host_active on lab_sessions (preview_host) where status in ('starting', 'running', 'stopping');
