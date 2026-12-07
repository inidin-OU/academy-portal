-- deploy: expand
alter table marketplace_sellers
  add column tax_number_platform bytea,
  add column iban_platform bytea;
