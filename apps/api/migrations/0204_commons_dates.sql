alter table commons_evidence add column stated_at date, add column applies_from date;
alter table commons_claims add column valid_from date, add column valid_until date;
create index commons_claims_valid_until_idx on commons_claims (valid_until) where valid_until is not null;
