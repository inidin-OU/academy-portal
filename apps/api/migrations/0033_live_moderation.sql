
alter table live_participants
  add column may_speak  boolean not null default false,
  add column removed_at timestamptz,
  add column removed_by uuid references users (id) on delete set null;
