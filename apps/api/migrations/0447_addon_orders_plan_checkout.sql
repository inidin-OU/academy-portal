alter table organisation_addon_orders drop constraint organisation_addon_orders_checkout_id_key;
create unique index organisation_addon_orders_checkout on organisation_addon_orders (checkout_id, addon) where checkout_id is not null;
