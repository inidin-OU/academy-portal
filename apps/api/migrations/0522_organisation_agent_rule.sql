-- deploy: expand (ADR 0503)
alter table tenants
  add column if not exists agent_rule text not null default 'allowed'
    constraint tenants_agent_rule_check check (agent_rule in ('allowed', 'read_only', 'off')),
  add column if not exists agent_rule_changed_at timestamptz,
  add column if not exists agent_rule_changed_by uuid;
grant update (agent_rule, agent_rule_changed_at, agent_rule_changed_by) on tenants to academy_app;
