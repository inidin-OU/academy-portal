
alter table tenants add column ai_for_learners boolean not null default false;
update tenants set ai_for_learners = true;
