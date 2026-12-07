-- backup before: media_proxy_refs
delete from media_proxy_refs;
alter table media_proxy_refs add column tenant_id uuid references tenants (id) on delete cascade;
create index media_proxy_refs_tenant_idx on media_proxy_refs (tenant_id);
revoke all on media_proxy_refs from academy_app;
