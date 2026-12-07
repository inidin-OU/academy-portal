alter table premium_settings add column ai_daily_budget_eur numeric(10, 2) not null default 0 check (ai_daily_budget_eur >= 0);
