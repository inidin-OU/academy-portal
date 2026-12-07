
create table pricing_plans (
  key text primary key check (key in ('free', 'pro', 'business', 'enterprise')),
  position integer not null,
  monthly_cents integer not null check (monthly_cents >= 0),
  yearly_cents integer check (yearly_cents >= 0),
  currency text not null default 'eur' check (currency = 'eur'),
  learners integer not null check (learners >= 0),
  extra_learners_cents integer check (extra_learners_cents >= 0),
  support_minutes integer not null default 0 check (support_minutes >= 0),
  base_share_cents integer not null default 0 check (base_share_cents >= 0),
  quotas jsonb not null default '{}'::jsonb,
  published boolean not null default false,
  updated_by uuid references accounts (id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into pricing_plans (key, position, monthly_cents, yearly_cents, learners, extra_learners_cents, support_minutes, base_share_cents, quotas) values
  ('free', 1, 0, null, 0, null, 0, 0,
    '{"knowledgeSources":0,"knowledgeDocuments":0,"knowledgeMb":0,"knowledgePages":0,"mediaGb":0,"deliveryGb":0,"liveHours":0,"liveRoomSize":0,"creativeRooms":0}'),
  ('pro', 2, 0, 0, 0, 0, 0, 0,
    '{"knowledgeSources":0,"knowledgeDocuments":0,"knowledgeMb":0,"knowledgePages":0,"mediaGb":0,"deliveryGb":0,"liveHours":0,"liveRoomSize":0,"creativeRooms":0}'),
  ('business', 3, 0, 0, 0, 0, 0, 0,
    '{"knowledgeSources":0,"knowledgeDocuments":0,"knowledgeMb":0,"knowledgePages":0,"mediaGb":0,"deliveryGb":0,"liveHours":0,"liveRoomSize":0,"creativeRooms":0}'),
  ('enterprise', 4, 0, 0, 0, 0, 0, 0,
    '{"knowledgeSources":0,"knowledgeDocuments":0,"knowledgeMb":0,"knowledgePages":0,"mediaGb":0,"deliveryGb":0,"liveHours":0,"liveRoomSize":0,"creativeRooms":0}');
create table pricing_costs (
  id boolean primary key default true check (id),
  costs jsonb not null,
  updated_by uuid references accounts (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into pricing_costs (costs) values ('{"aiInputPerMillion":0,"aiOutputPerMillion":0,"requestInputTokens":0,"requestOutputTokens":0,"companionRequestsPerLearner":0,"learnerRequestsHeavy":0,"deeplPerMillionChars":0,"charsPerTranslation":0,"translationsPerLearner":0,"serverBase":0,"storagePerGb":0,"deliveryPerGb":0,"livePerHour":0,"knowledgePerPage":0,"supportPerHour":0,"paymentPercent":0,"paymentFixed":0,"vatPercent":0,"proFeaturesPerLearner":0,"proSupportPerLearner":0,"buffer":0,"targetMargin":0}');
alter table premium_settings add column ai_daily_requests integer not null default 0 check (ai_daily_requests between 0 and 10000);
update premium_settings set year_cents = 0 where year_cents is null;
