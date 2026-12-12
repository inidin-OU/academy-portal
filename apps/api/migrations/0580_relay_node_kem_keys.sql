-- deploy: expand (a new table; the code before this release neither reads nor writes it)
create table relay_node_kem_keys (
  hash       text primary key check (hash ~ '^[A-Za-z0-9_-]{43}$'),
  public_key text not null check (length(public_key) between 1000 and 4000 and public_key ~ '^[A-Za-z0-9_-]+$'),
  created_at timestamptz not null default now()
);
revoke all on relay_node_kem_keys from academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_relay') then
    grant select, insert on relay_node_kem_keys to academy_relay;
  end if;
end $$;
