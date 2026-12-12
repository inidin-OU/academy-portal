-- deploy: expand
insert into platform_settings (key, value) values ('purposeKeysSince', to_jsonb(now()))
  on conflict (key) do nothing;
