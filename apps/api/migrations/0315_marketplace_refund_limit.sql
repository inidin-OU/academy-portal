
alter table platform_marketplace
  add column refund_limit_buyer int not null default 3 check (refund_limit_buyer between 0 and 1000),
  add column refund_limit_organisation int not null default 20 check (refund_limit_organisation between 0 and 100000),
  add column refund_limit_days int not null default 365 check (refund_limit_days between 1 and 3650);

alter table orders
  add column refund_fees_kept boolean;
