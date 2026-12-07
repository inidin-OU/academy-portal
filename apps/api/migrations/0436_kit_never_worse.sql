alter table kit_block_versions
  add column thinner_accepted text,
  add column approval_sources jsonb check (approval_sources is null or jsonb_typeof(approval_sources) = 'array');
