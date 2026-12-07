
do $migration$
declare
  c record;
begin
  for c in
    select con.conrelid::regclass as tbl, con.conname
    from pg_constraint con
    where con.contype = 'c'
      and con.conrelid in ('oauth_clients'::regclass, 'oauth_codes'::regclass, 'oauth_refresh_tokens'::regclass, 'access_tokens'::regclass, 'account_access_tokens'::regclass)
      and pg_get_constraintdef(con.oid) like '%learn:read%'
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end
$migration$;

alter table oauth_clients add constraint oauth_clients_scopes_check
  check (cardinality(scopes) >= 1 and scopes <@ array['mcp', 'learn:read', 'learn:write', 'messages', 'purchase', 'voice']);
alter table oauth_codes add constraint oauth_codes_scopes_check
  check (cardinality(scopes) >= 1 and scopes <@ array['mcp', 'learn:read', 'learn:write', 'messages', 'purchase', 'voice']);
alter table oauth_refresh_tokens add constraint oauth_refresh_tokens_scopes_check
  check (cardinality(scopes) >= 1 and scopes <@ array['mcp', 'learn:read', 'learn:write', 'messages', 'purchase', 'voice']);
alter table access_tokens add constraint access_tokens_oauth_scopes_check
  check (oauth_scopes is null or (cardinality(oauth_scopes) >= 1 and oauth_scopes <@ array['mcp', 'learn:read', 'learn:write', 'messages', 'purchase', 'voice']));
alter table account_access_tokens add constraint account_access_tokens_oauth_scopes_check
  check (oauth_scopes is null or (cardinality(oauth_scopes) >= 1 and oauth_scopes <@ array['mcp', 'learn:read', 'learn:write', 'messages', 'purchase', 'voice']));

update oauth_clients set scopes = array['learn:read', 'learn:write', 'messages', 'purchase', 'voice']
where id = '40b0062d-8661-4452-9bac-9f661b06beee';
