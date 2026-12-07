
alter table organisation_payments
  add column own_klarna boolean not null default false;
