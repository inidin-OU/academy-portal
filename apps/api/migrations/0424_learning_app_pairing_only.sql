update oauth_clients
set scopes = array['learn:read', 'learn:write', 'messages', 'voice']
where id = '40b0062d-8661-4452-9bac-9f661b06beee';
update account_access_tokens set revoked_at = now()
where client_id = '40b0062d-8661-4452-9bac-9f661b06beee' and device_id is null and revoked_at is null;
update access_tokens set revoked_at = now()
where client_id = '40b0062d-8661-4452-9bac-9f661b06beee' and device_id is null and revoked_at is null;
update oauth_refresh_tokens set revoked_at = now()
where client_id = '40b0062d-8661-4452-9bac-9f661b06beee' and device_id is null and revoked_at is null;
delete from oauth_codes where client_id = '40b0062d-8661-4452-9bac-9f661b06beee';
