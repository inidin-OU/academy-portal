-- deploy: expand
create or replace function public.console_organisation_signups()
returns table (id uuid, email text, organisation_name text, slug text, kind text, region text, locale text,
  created_at timestamptz, expires_at timestamptz, claimed_at timestamptz, beta_code_used boolean)
language sql stable security definer set search_path = pg_catalog, public as $$
  select s.id, s.email, s.request->>'tenantName', s.request->>'tenantSlug', s.request->>'kind', s.request->>'region', s.request->>'locale',
    s.created_at, s.expires_at, s.claimed_at, s.beta_code is not null
  from organisation_signups s order by s.created_at desc
$$;
revoke all on function public.console_organisation_signups() from public;
