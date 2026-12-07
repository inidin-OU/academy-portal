
alter table live_sessions
  add column captions_on boolean not null default false,
  add column captions_language text check (captions_language ~ '^[a-z]{2}$');

create table live_transcript (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  session_id   uuid not null references live_sessions (id) on delete cascade,
  speaker_id   uuid references users (id) on delete set null,
  language     text not null,
  text         text not null,
  spoken_at    timestamptz not null default now()
);
create index live_transcript_session_idx on live_transcript (session_id, spoken_at);
create index live_transcript_speaker_idx on live_transcript (speaker_id);
alter table live_transcript enable row level security;
create policy tenant_isolation on live_transcript
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on live_transcript to academy_app;
