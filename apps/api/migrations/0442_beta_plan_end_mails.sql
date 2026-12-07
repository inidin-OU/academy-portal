alter table organisation_plans
  add column end_announced_for date,
  add column end_reminded_for date;
grant update (end_announced_for, end_reminded_for) on organisation_plans to academy_app;
