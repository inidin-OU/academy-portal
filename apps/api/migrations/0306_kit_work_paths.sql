alter table kit_topics add column tenant_id uuid references tenants (id) on delete cascade;
alter table kit_topics add column work_path text not null default 'public' check (work_path in ('public', 'org_internal', 'org_public'));
alter table kit_topics add constraint kit_topics_work_path_owner check ((tenant_id is null) = (work_path = 'public'));
alter table kit_topics drop constraint kit_topics_key_key;
create unique index kit_topics_key_platform on kit_topics (key) where tenant_id is null;
create unique index kit_topics_key_tenant on kit_topics (tenant_id, key) where tenant_id is not null;
alter table kit_sources add column tenant_id uuid references tenants (id) on delete cascade;
alter table kit_sources drop constraint kit_sources_url_key;
create unique index kit_sources_url_shared on kit_sources (url) where tenant_id is null;
create unique index kit_sources_url_tenant on kit_sources (tenant_id, url) where tenant_id is not null;
alter table kit_sources drop constraint kit_sources_approval_check;
alter table kit_sources add constraint kit_sources_approval_check check (approval in ('check', 'person', 'contract', 'internal'));
alter table kit_sources add constraint kit_sources_internal_private check ((approval = 'internal') <= (tenant_id is not null));
alter table kit_catalog add column tenant_id uuid references tenants (id) on delete cascade;
create index kit_catalog_tenant on kit_catalog (tenant_id);
create function kit_topic_key(tenant uuid, key text) returns text language sql immutable as $$
  select case when tenant is null then key else tenant::text || '/' || key end
$$;
