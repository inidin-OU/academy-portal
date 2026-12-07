
alter table oauth_clients add column first_party boolean not null default false;

insert into oauth_clients (id, name, redirect_uris, scopes, first_party)
values ('40b0062d-8661-4452-9bac-9f661b06beee', 'Learning Companion',
        array['http://127.0.0.1/app/oauth/callback', 'http://[::1]/app/oauth/callback'],
        array['learn:read', 'learn:write', 'messages', 'purchase'], true)
on conflict (id) do nothing;
