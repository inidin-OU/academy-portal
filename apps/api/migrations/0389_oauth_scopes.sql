
alter table oauth_clients add column scopes text[] not null default '{mcp}'
  check (cardinality(scopes) >= 1 and scopes <@ array['mcp', 'learn:read', 'learn:write', 'messages', 'purchase']);

alter table oauth_codes add column scopes text[] not null default '{mcp}'
  check (cardinality(scopes) >= 1 and scopes <@ array['mcp', 'learn:read', 'learn:write', 'messages', 'purchase']);

alter table oauth_refresh_tokens add column scopes text[] not null default '{mcp}'
  check (cardinality(scopes) >= 1 and scopes <@ array['mcp', 'learn:read', 'learn:write', 'messages', 'purchase']);

alter table access_tokens add column oauth_scopes text[]
  check (oauth_scopes is null or (cardinality(oauth_scopes) >= 1 and oauth_scopes <@ array['mcp', 'learn:read', 'learn:write', 'messages', 'purchase']));
