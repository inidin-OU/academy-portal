-- deploy: expand (ADR 0504)

alter table ai_usage
  add column prompt_version text,
  add column schema_version text,
  add column request_params jsonb;
comment on column ai_usage.prompt_version is 'The task prompt''s version: p- and the start of the SHA-256 of the system text the caller gave (ADR 0510)';
comment on column ai_usage.schema_version is 'The output contract''s version: s- (JSON Schema), c- (numbered citations) or search_result (Anthropic''s native citations) (ADR 0510)';
comment on column ai_usage.request_params is 'The inference parameters as sent: output limit, effort or thinking, response format, a temperature when set (ADR 0510)';
