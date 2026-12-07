-- deploy: expand
alter table package_statements drop constraint package_statements_pkey;
alter table package_statements add primary key (tenant_id, id);
