-- deploy: expand
alter table lti_platforms drop constraint if exists lti_platforms_issuer_client_id_key;
create unique index if not exists lti_platforms_tenant_issuer_client on lti_platforms (tenant_id, issuer, client_id);
create index if not exists lti_platforms_issuer_client_idx on lti_platforms (issuer, client_id, created_at);
