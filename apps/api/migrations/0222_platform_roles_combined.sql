
alter table platform_admins add column roles text[] not null default '{admin}'
  constraint platform_admins_roles_check check (
    cardinality(roles) between 1 and 7
    and roles <@ array['admin', 'operations', 'support', 'content', 'accounting', 'auditor', 'reviewer']::text[]
  );
update platform_admins set roles = array[role];
alter table platform_admins drop column role;
