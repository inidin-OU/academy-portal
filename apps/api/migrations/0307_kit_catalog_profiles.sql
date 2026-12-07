alter table kit_catalog add column profile jsonb check (profile is null or jsonb_typeof(profile) = 'object');
