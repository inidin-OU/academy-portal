-- deploy: expand (a new table and view; the code before this release neither reads nor writes them)
create table tls_handshakes (
  component  text not null,        -- 'api' | 'relay' | 'connector-host' | 'lab-node:<node id>'
  host       text not null,        -- the servername, else the remote address
  tls_group  text not null,        -- 'X25519MLKEM768', 'X25519', 'P-256', 'P-384', ...
  first_seen timestamptz not null,
  last_seen  timestamptz not null,
  handshakes bigint not null,
  primary key (component, host, tls_group)
);
grant select, insert, update, delete on tls_handshakes to academy_app;
create or replace view ops_tls_handshakes as
select component, host, tls_group, first_seen, last_seen, handshakes from tls_handshakes;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_relay') then
    grant select, insert, update, delete on tls_handshakes to academy_relay;
  end if;
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select on ops_tls_handshakes to academy_admin_core;
  end if;
end $$;
