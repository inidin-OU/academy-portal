
alter table live_sessions add column mentoring_workspace_id uuid references mentoring_workspaces (id) on delete cascade;
create index live_sessions_mentoring_idx on live_sessions (mentoring_workspace_id) where mentoring_workspace_id is not null;
update live_sessions s set mentoring_workspace_id = b.workspace_id from bookings b where b.live_session_id = s.id;
alter table mentoring_workspaces add column call_session_id uuid references live_sessions (id) on delete set null;

create policy mentoring_member on live_sessions as restrictive
  using (mentoring_workspace_id is null or mentoring_can_see(mentoring_workspace_id))
  with check (mentoring_workspace_id is null or mentoring_can_see(mentoring_workspace_id));
update live_sessions set recording_mode = 'off', recording_started_at = null
where mentoring_workspace_id is not null and recording_video_asset_id is null;
