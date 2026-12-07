
alter table platform_marketplace
  add column klarna text[] not null default '{}'
    check (klarna <@ array['stripe', 'mollie', 'mangopay', 'adyen', 'viva']::text[]);
