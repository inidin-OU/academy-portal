delete from lti_users l
using users u
where u.id = l.user_id
  and (u.account_id is not null
    or exists (select 1 from audit_log a
               where a.tenant_id = l.tenant_id and a.action = 'lti.user_linked' and a.target = 'user:' || l.user_id::text
                 and a.details->>'created' = 'false'));
