
alter table relay_sessions
  add column if not exists charge jsonb check (charge is null or jsonb_typeof(charge) = 'object'),
  add column if not exists minutes_owner text check (minutes_owner ~ '^[au]:[0-9a-f-]{36}$'),
  add column if not exists charged_at timestamptz,
  add column if not exists ref_id uuid,
  add column if not exists stop_requested_at timestamptz;

create index if not exists relay_sessions_uncharged_idx on relay_sessions (minutes_owner) where charge is not null and charged_at is null;
create index if not exists relay_sessions_ref_idx on relay_sessions (ref_id) where ref_id is not null;
create index if not exists relay_sessions_stop_idx on relay_sessions (node_id) where stop_requested_at is not null and ended_at is null;
