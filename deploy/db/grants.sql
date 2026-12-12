do $$ begin
  if exists (select from pg_roles where rolname = 'academy_relay') and to_regclass('public.relay_nodes') is not null then
    grant select, insert on public.relay_nodes to academy_relay;
    grant update (region, public_url, capacity, public_key, version, active_sessions, last_seen_at) on public.relay_nodes to academy_relay;
  end if;
  if exists (select from pg_roles where rolname = 'academy_relay') and to_regclass('public.relay_sessions') is not null then
    grant select on public.relay_sessions to academy_relay;
    grant update (ticket_hash, credential, connected_at, ended_at, seconds, frames_in, frames_out, end_reason) on public.relay_sessions to academy_relay;
  end if;
  if exists (select from pg_roles where rolname = 'academy_relay') and to_regclass('public.relay_node_kem_keys') is not null then
    grant select, insert on public.relay_node_kem_keys to academy_relay;
  end if;
  if exists (select from pg_roles where rolname = 'academy_relay') and to_regclass('public.tls_handshakes') is not null then
    grant select, insert, update, delete on public.tls_handshakes to academy_relay;
  end if;
end $$;
