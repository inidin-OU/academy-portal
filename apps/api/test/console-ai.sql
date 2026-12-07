do $$
begin
  if to_regclass('platform.ai_connections') is null then
    create table platform.ai_connections (
      id                 uuid primary key default gen_random_uuid(),
      tenant_id          uuid check (tenant_id is null),
      name               text not null check (length(name) between 1 and 80),
      vendor             text not null check (vendor in ('anthropic', 'openai', 'mistral', 'gemini', 'compatible', 'azure', 'elevenlabs')),
      api_key            text,
      key_hint           text,
      endpoint           text,
      account_name       text,
      monthly_budget_eur numeric(10, 2) check (monthly_budget_eur is null or monthly_budget_eur >= 0),
      checked_at         timestamptz,
      check_error        text,
      updated_by         uuid,
      created_at         timestamptz not null default now(),
      updated_at         timestamptz not null default now()
    );
    create unique index ai_connections_name_idx on platform.ai_connections (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
    create index ai_connections_tenant_idx on platform.ai_connections (tenant_id);
  end if;

  if to_regclass('platform.ai_models') is null then
    create table platform.ai_models (
      id                 uuid primary key default gen_random_uuid(),
      connection_id      uuid not null references platform.ai_connections (id) on delete cascade,
      tenant_id          uuid check (tenant_id is null),
      kind               text not null check (kind in ('chat', 'embeddings', 'transcription', 'speech', 'pronunciation', 'voice')),
      model              text not null check (length(model) between 1 and 200),
      input_price        numeric(10, 4) check (input_price is null or input_price >= 0),
      output_price       numeric(10, 4) check (output_price is null or output_price >= 0),
      created_at         timestamptz not null default now(),
      role               text not null check (role in ('reasoning', 'standard', 'fast', 'embeddings', 'transcription', 'speech', 'pronunciation', 'voice')),
      voice              text check (voice is null or length(voice) between 1 and 200),
      effort             text check (effort in ('low', 'medium', 'high', 'xhigh', 'max')),
      cache_read_price   numeric(10, 4) check (cache_read_price is null or cache_read_price >= 0),
      cache_write_price  numeric(10, 4) check (cache_write_price is null or cache_write_price >= 0),
      constraint ai_models_connection_role_key unique (connection_id, role)
    );
    create index ai_models_tenant_idx on platform.ai_models (tenant_id);
    comment on column platform.ai_models.input_price is 'Euros per million tokens (language, embeddings), per minute of audio (transcription, pronunciation, voice), per million characters (speech); null: unknown';
    comment on column platform.ai_models.effort is 'How hard the model thinks (language models only); null: the platform default (AI_EFFORT)';
    comment on column platform.ai_models.cache_read_price is 'Euros per million input tokens read from the provider''s cache; null: the provider''s usual share of input_price';
    comment on column platform.ai_models.cache_write_price is 'Euros per million input tokens written to the provider''s cache (Anthropic); null: the provider''s usual share of input_price';
  end if;

  if to_regclass('platform.ai_scope_settings') is null then
    create table platform.ai_scope_settings (
      tenant_id   uuid check (tenant_id is null),
      enabled     boolean not null default true,
      updated_by  uuid,
      updated_at  timestamptz not null default now()
    );
    create unique index ai_scope_settings_scope_idx on platform.ai_scope_settings (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid));
  end if;

  if to_regclass('platform.ai_task_routes') is null then
    create table platform.ai_task_routes (
      id             uuid primary key default gen_random_uuid(),
      tenant_id      uuid check (tenant_id is null),
      purpose        text not null check (purpose ~ '^[a-z][a-z_.]{1,60}$'),
      position       smallint not null check (position between 0 and 9),
      connection_id  uuid not null references platform.ai_connections (id) on delete cascade
    );
    create unique index ai_task_routes_slot_idx on platform.ai_task_routes (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), purpose, position);
    create index ai_task_routes_connection_idx on platform.ai_task_routes (connection_id);
  end if;

  if to_regclass('platform.ai_task_efforts') is null then
    create table platform.ai_task_efforts (
      id          uuid primary key default gen_random_uuid(),
      tenant_id   uuid check (tenant_id is null),
      purpose     text not null check (purpose ~ '^[a-z][a-z_.]{1,60}$'),
      effort      text not null check (effort in ('low', 'medium', 'high', 'xhigh', 'max')),
      updated_by  uuid,
      updated_at  timestamptz not null default now()
    );
    comment on table platform.ai_task_efforts is 'A task''s effort above its models'' own (ADR 0416)';
    create unique index ai_task_efforts_slot_idx on platform.ai_task_efforts (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), purpose);
  end if;

  if to_regclass('platform.ai_cost_estimates') is null then
    create table platform.ai_cost_estimates (
      id           uuid primary key default gen_random_uuid(),
      tenant_id    uuid check (tenant_id is null),
      kind         text not null check (kind = 'kit_block'),
      eur          numeric(12, 4) not null check (eur >= 0),
      detail       jsonb not null default '{}'::jsonb,
      computed_at  timestamptz not null default now()
    );
    comment on table platform.ai_cost_estimates is 'Cost estimates (ADR 0418): kit_block = writing one block with its checks, at the current models and effort; the portal makes them, the console shows them';
    create unique index ai_cost_estimates_slot_idx on platform.ai_cost_estimates (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), kind);
  end if;

  if to_regclass('platform.knowledge_providers') is null then
    create table platform.knowledge_providers (
      id             uuid primary key default gen_random_uuid(),
      tenant_id      uuid check (tenant_id is null),
      name           text not null check (length(name) between 2 and 120),
      protocol       text not null check (protocol in ('rest', 'mcp')),
      endpoint       text not null check (endpoint ~ '^https://'),
      auth_header    text,
      secret         text,
      config         jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
      rights         text not null,
      duties         text[] not null default '{}'::text[],
      cautions       text,
      terms_url      text,
      contract       text,
      trust          text not null default 'expert' check (trust in ('official', 'expert', 'general', 'low')),
      languages      text[] not null default '{}'::text[],
      enabled        boolean not null default false,
      cost_per_call  numeric(10, 4) not null default 0 check (cost_per_call >= 0),
      monthly_eur    numeric(10, 2) check (monthly_eur is null or monthly_eur >= 0),
      created_by     uuid,
      created_at     timestamptz not null default now(),
      updated_at     timestamptz not null default now()
    );
    create index knowledge_providers_tenant on platform.knowledge_providers (tenant_id);
  end if;

  if to_regclass('platform.knowledge_provider_calls') is null then
    create table platform.knowledge_provider_calls (
      provider_id  uuid not null references platform.knowledge_providers (id) on delete cascade,
      tenant_id    uuid check (tenant_id is null),
      at           timestamptz not null default now(),
      cost_eur     numeric(10, 4) not null default 0,
      hits         integer not null default 0
    );
    create index knowledge_provider_calls_month on platform.knowledge_provider_calls (provider_id, at);
  end if;

  if to_regclass('platform.live_provider_approvals') is null then
    create table platform.live_provider_approvals (
      id                uuid primary key default gen_random_uuid(),
      tenant_id         uuid check (tenant_id is null),
      provider          text not null check (provider in ('openai', 'mistral', 'liveavatar')),
      mode              text not null check (mode in ('live_conversation', 'live_transcription', 'live_tutor', 'presenter')),
      legal_basis       text not null check (length(legal_basis) between 3 and 2000),
      dpa_reference     text not null check (length(dpa_reference) between 3 and 1000),
      transfer_basis    text not null check (transfer_basis in ('eu_only', 'adequacy', 'scc', 'other')),
      transfer_details  text not null check (length(transfer_details) between 3 and 2000),
      data_flows        text not null check (length(data_flows) between 3 and 4000),
      review_on         date,
      recorded_by       uuid,
      recorded_at       timestamptz not null default now(),
      updated_by        uuid,
      updated_at        timestamptz not null default now(),
      check ((provider = 'openai' and mode = 'live_conversation') or (provider = 'mistral' and mode = 'live_transcription')
        or (provider = 'liveavatar' and mode in ('live_tutor', 'presenter')))
    );
    create unique index live_provider_approvals_pair_idx on platform.live_provider_approvals (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), provider, mode);
  end if;
end $$;
