-- deploy: expand (who an organisation serves: only its own people, or outside participants too; ADR 0485)
alter table tenants
  add column audience text not null default 'internal' check (audience in ('internal', 'external')),
  add column audience_set_at timestamptz,
  add column audience_set_by uuid;
update tenants t set audience = 'external'
where exists (select 1 from organisation_profiles p where p.tenant_id = t.id and p.published)
  or exists (select 1 from users u where u.tenant_id = t.id and u.external)
  or exists (select 1 from orders o where o.tenant_id = t.id)
  or exists (select 1 from course_offers c where c.tenant_id = t.id)
  or exists (select 1 from live_sessions s where s.tenant_id = t.id and (s.price_cents is not null or s.visibility = 'public'))
  or exists (select 1 from mentoring_packages m where m.tenant_id = t.id and m.price_cents is not null)
  or exists (select 1 from courses c where c.tenant_id = t.id and (c.listed_publicly or c.price_cents is not null))
  or exists (select 1 from marketplace_sellers s where s.tenant_id = t.id)
  or exists (select 1 from personal_academies a where a.tenant_id = t.id);
update tenants t set audience_set_at = now()
where exists (select 1 from personal_academies a where a.tenant_id = t.id);

grant update (audience, audience_set_at, audience_set_by) on tenants to academy_app;
