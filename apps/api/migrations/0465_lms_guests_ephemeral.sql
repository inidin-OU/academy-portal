-- deploy: expand
alter table users add column lms_guest_until timestamptz;
create index users_lms_guest_until_idx on users (lms_guest_until) where lms_guest_until is not null and erased_at is null;
update users u set lms_guest_until = 'infinity'
where u.account_id is null and u.erased_at is null
  and (
    exists (select 1 from audit_log a where a.tenant_id = u.tenant_id and a.action = 'cmi5.user_linked' and a.target = 'user:' || u.id::text)
    or exists (select 1 from audit_log a where a.tenant_id = u.tenant_id and a.action = 'lti.user_linked' and a.target = 'user:' || u.id::text
               and a.details ->> 'created' = 'true')
  );
create table lms_guest_notices (
  tenant_id    uuid primary key references tenants (id) on delete cascade,
  guests       integer not null,
  mailed_at    timestamptz,
  erase_after  timestamptz,
  attempts     integer not null default 0
);
insert into lms_guest_notices (tenant_id, guests)
select tenant_id, count(*) from users where lms_guest_until = 'infinity' group by tenant_id;
