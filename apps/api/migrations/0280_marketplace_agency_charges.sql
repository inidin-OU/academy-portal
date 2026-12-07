
alter table orders drop constraint orders_stripe_account_check;
alter table orders add constraint orders_stripe_account_check check (stripe_account in ('organisation', 'platform', 'connected'));
alter table orders add column stripe_connected_account text;
create index orders_connected_session on orders (stripe_connected_account, checkout_session_id) where stripe_connected_account is not null;
alter table platform_stripe add column connect_webhook_secret bytea;
alter table marketplace_entries add column settled boolean not null default false;
