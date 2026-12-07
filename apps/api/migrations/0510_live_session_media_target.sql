-- deploy: expand (a live session's media server: the console's RTC target it was pinned to; ADR 0477)
alter table live_sessions add column if not exists media_target uuid;
