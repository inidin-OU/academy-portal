alter table tenants
  add column staff_estimate_on boolean not null default true,
  add column staff_estimate_confirmed_at timestamptz,
  add column staff_estimate_confirmed_by uuid;
grant update (staff_estimate_on, staff_estimate_confirmed_at, staff_estimate_confirmed_by) on tenants to academy_app;
