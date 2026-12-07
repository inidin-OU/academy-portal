update pricing_plans set monthly_cents = 0, yearly_cents = 0, extra_learners_cents = 0, updated_at = now() where key = 'pro';
update pricing_plans set monthly_cents = 0, yearly_cents = 0, extra_learners_cents = 0, updated_at = now() where key = 'business';
update pricing_plans set monthly_cents = 0, yearly_cents = 0, extra_learners_cents = 0, updated_at = now() where key = 'enterprise';
update premium_settings set month_cents = 0, year_cents = 0, updated_at = now();
alter table premium_settings
  add column course_prices jsonb not null default '{"short":{"cents":0,"points":0},"medium":{"cents":0,"points":0},"long":{"cents":0,"points":0}}'::jsonb,
  add column course_points_month integer not null default 0 check (course_points_month between 0 and 1000),
  add column course_discount_percent integer not null default 0 check (course_discount_percent between 0 and 90);
update pricing_costs set costs = jsonb_set(costs, '{storagePerGb}', '0'::jsonb), updated_at = now();
