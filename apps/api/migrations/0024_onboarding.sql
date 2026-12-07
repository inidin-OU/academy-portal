
alter table users add column onboarded_at timestamptz;
alter table users add column onboarding_goal text;
update users set onboarded_at = now();
