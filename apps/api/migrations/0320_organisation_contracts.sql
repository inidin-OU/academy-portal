alter table processing_agreements rename to organisation_contracts;
alter index processing_agreements_tenant_idx rename to organisation_contracts_tenant_idx;
alter table organisation_contracts add column kind text not null default 'dpa' check (kind in ('terms', 'dpa'));
alter table organisation_contracts alter column kind drop default;
alter table organisation_contracts drop constraint processing_agreements_tenant_id_version_key;
alter table organisation_contracts add constraint organisation_contracts_tenant_kind_version_key unique (tenant_id, kind, version);
alter table organisation_profiles rename column processing_details to contract_details;
