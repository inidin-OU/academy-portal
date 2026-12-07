
create table live_breakout_rooms (
  tenant_id     uuid not null references tenants (id) on delete cascade,
  session_id    uuid not null references live_sessions (id) on delete cascade,
  number        int not null check (number between 1 and 50),
  name          text check (name is null or length(name) between 1 and 80),
  whiteboard_id uuid references whiteboards (id) on delete set null,
  board_open    boolean not null default false,
  primary key (session_id, number)
);
alter table live_breakout_rooms enable row level security;
create policy tenant_isolation on live_breakout_rooms
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on live_breakout_rooms to academy_app;
