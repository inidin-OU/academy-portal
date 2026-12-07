alter table tenants
  add column ai_functions_off text[] not null default '{}'
    check (ai_functions_off <@ array['placement', 'evidence', 'language_feedback']::text[]);
