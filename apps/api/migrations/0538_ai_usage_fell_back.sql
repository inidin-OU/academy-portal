-- deploy: expand (ADR 0546)
alter table ai_usage
  add column fell_back jsonb constraint ai_usage_fell_back_array check (fell_back is null or jsonb_typeof(fell_back) = 'array');
create index ai_usage_fell_back_idx on ai_usage (created_at) where fell_back is not null;
