
alter table relay_sessions drop constraint relay_sessions_provider_check;
alter table relay_sessions add constraint relay_sessions_provider_check check (provider in ('openai', 'mistral', 'liveavatar'));
alter table relay_sessions drop constraint relay_sessions_mode_check;
alter table relay_sessions add constraint relay_sessions_mode_check check (mode in ('live_conversation', 'live_transcription', 'live_avatar'));
alter table relay_sessions drop constraint relay_sessions_credential_check;
alter table relay_sessions add constraint relay_sessions_credential_check check (length(credential) <= 400000);
alter table provider_deletions drop constraint provider_deletions_reason_check;
alter table provider_deletions add constraint provider_deletions_reason_check
  check (reason in ('video_deleted', 'presentation_deleted', 'live_tutor_off', 'likeness_deleted', 'person_erased', 'organisation_erased', 'avatar_context_unused'));
