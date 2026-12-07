alter table kit_topics add column budget_eur numeric(10, 2) check (budget_eur is null or budget_eur > 0);
