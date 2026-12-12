-- deploy: expand (two columns with defaults; the code before this release reads neither)
alter table tenant_keys
  add column wrap_source text not null default 'platform' check (wrap_source in ('platform', 'okms')),
  add column wrap_ref text,
  add column rewrapped_at timestamptz,
  add constraint tenant_keys_wrap_ref_check check ((wrap_source = 'okms') = (wrap_ref is not null));
