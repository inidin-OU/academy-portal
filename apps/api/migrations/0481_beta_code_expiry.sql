-- deploy: expand
alter table beta_codes add column valid_until timestamptz not null default (now() + interval '30 days');
update beta_codes set valid_until = now() + interval '30 days' where used_at is null;
