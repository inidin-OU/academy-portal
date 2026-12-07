-- deploy: expand
alter table ai_connections drop constraint if exists ai_connections_vendor_check;
alter table ai_connections add constraint ai_connections_vendor_check check (vendor in ('anthropic', 'openai', 'mistral', 'gemini', 'compatible', 'azure', 'elevenlabs'));
