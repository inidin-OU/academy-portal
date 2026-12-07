
alter table ai_models
  add column cache_read_price numeric(10,4) check (cache_read_price is null or cache_read_price >= 0),
  add column cache_write_price numeric(10,4) check (cache_write_price is null or cache_write_price >= 0);
comment on column ai_models.cache_read_price is 'Euros per million input tokens read from the provider''s cache; null: the provider''s usual share of input_price';
comment on column ai_models.cache_write_price is 'Euros per million input tokens written to the provider''s cache (Anthropic); null: the provider''s usual share of input_price';

alter table ai_usage add column effort text check (effort in ('low', 'medium', 'high', 'xhigh', 'max'));
comment on column ai_usage.effort is 'The effort the call thought with (ADR 0416); null: none sent or not recorded';

create table ai_cost_estimates (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid references tenants (id) on delete cascade,
  kind         text not null check (kind in ('kit_block')),
  eur          numeric(12,4) not null check (eur >= 0),
  detail       jsonb not null default '{}',
  computed_at  timestamptz not null default now()
);
comment on table ai_cost_estimates is 'Cost estimates per scope (ADR 0418): kit_block = writing one block with its checks, at the current models and effort; tenant_id null: the platform''s';
create unique index ai_cost_estimates_slot_idx on ai_cost_estimates (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), kind);
alter table ai_cost_estimates enable row level security;
create policy tenant_isolation on ai_cost_estimates
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on ai_cost_estimates to academy_app;
