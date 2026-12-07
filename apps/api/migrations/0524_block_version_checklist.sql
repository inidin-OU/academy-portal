-- deploy: expand (ADR 0505)
alter table kit_block_versions add column if not exists checklist jsonb;
