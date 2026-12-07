insert into platform_settings (key, value) values ('unsubscribeLinksPerConsentSince', to_jsonb(now()))
  on conflict (key) do nothing;
