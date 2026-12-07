-- deploy: expand (ADR 0562)
create or replace function public.console_media_bytes(p_tenants uuid[])
returns table (tenant_id uuid, bytes numeric)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select x.tenant_id, sum(x.b) from (
    select v.tenant_id, v.size_bytes::numeric as b from public.video_assets v where v.tenant_id = any(p_tenants)
    union all select f.tenant_id, f.size_bytes from public.course_files f where f.tenant_id = any(p_tenants)
    union all select lp.tenant_id, lp.size_bytes from public.lesson_pictures lp where lp.tenant_id = any(p_tenants)
    union all select d.tenant_id, d.size_bytes from public.diagram_files d where d.tenant_id = any(p_tenants)
    union all select l.tenant_id, l.size_bytes from public.live_session_files l where l.tenant_id = any(p_tenants)
    union all select m.tenant_id, m.size_bytes from public.mentoring_files m where m.tenant_id = any(p_tenants)
    union all select s.tenant_id, s.bytes from public.scorm_packages s where s.tenant_id = any(p_tenants)
    union all select p.tenant_id, p.bytes from public.learning_packages p where p.tenant_id = any(p_tenants)
    union all select a.tenant_id, coalesce(a.file_size, 0) from public.assignment_submissions a where a.tenant_id = any(p_tenants)
    union all select sp.tenant_id, coalesce(ca.bytes, ca.reserved_bytes) from public.creative_assets ca
      join public.creative_artifacts ar on ar.id = ca.artifact_id join public.creative_spaces sp on sp.id = ar.space_id
      where sp.tenant_id = any(p_tenants)
  ) x group by x.tenant_id
$$;
