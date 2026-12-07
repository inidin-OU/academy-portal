alter table tenants add column ai_daily_token_budget bigint check (ai_daily_token_budget > 0);
