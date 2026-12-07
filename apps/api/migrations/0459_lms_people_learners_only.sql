-- deploy: expand
update users u set roles = '{student}'
where u.account_id is null
  and u.erased_at is null
  and 'trainer' = any(u.roles)
  and exists (select 1 from lti_users l where l.user_id = u.id)
  and exists (
    select 1 from audit_log a
    where a.tenant_id = u.tenant_id and a.action = 'lti.user_linked' and a.target = 'user:' || u.id::text
      and a.details ->> 'created' = 'true'
  );
