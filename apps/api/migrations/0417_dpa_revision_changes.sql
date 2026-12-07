alter table platform_operator add column dpa_revision_changes jsonb
  check (dpa_revision_changes is null or jsonb_typeof(dpa_revision_changes) = 'object');
