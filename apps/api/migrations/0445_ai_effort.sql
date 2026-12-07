
alter table ai_models add column effort text check (effort in ('low', 'medium', 'high', 'xhigh', 'max'));
comment on column ai_models.effort is 'How hard the model thinks (language models only); null: the platform default (AI_EFFORT)';

create table ai_task_efforts (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid references tenants (id) on delete cascade,
  purpose     text not null check (purpose ~ '^[a-z][a-z_.]{1,60}$'),
  effort      text not null check (effort in ('low', 'medium', 'high', 'xhigh', 'max')),
  updated_by  uuid,
  updated_at  timestamptz not null default now()
);
comment on table ai_task_efforts is 'A task''s effort above its models'' own (ADR 0416); tenant_id null: the platform''s';
create unique index ai_task_efforts_slot_idx on ai_task_efforts (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), purpose);
alter table ai_task_efforts enable row level security;
create policy tenant_isolation on ai_task_efforts
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on ai_task_efforts to academy_app;
