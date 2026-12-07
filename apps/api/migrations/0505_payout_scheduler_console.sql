-- deploy: expand (one settings row, `on conflict do nothing`; the portal's ADR 0469)
insert into platform_settings (key, value) values ('payoutScheduler', '"console"'::jsonb)
on conflict (key) do nothing;
