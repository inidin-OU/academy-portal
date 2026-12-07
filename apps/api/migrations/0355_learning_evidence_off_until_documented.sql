alter table tenants alter column ai_functions_off set default '{evidence}';
update tenants set ai_functions_off = array_append(ai_functions_off, 'evidence') where not ('evidence' = any (ai_functions_off));

alter table tenants
  add column evidence_documented_at timestamptz,
  add column evidence_documented_by uuid,
  add column evidence_documented_note text check (evidence_documented_note is null or char_length(evidence_documented_note) between 10 and 1000);
alter table companion_settings add column record_evidence boolean not null default false;
