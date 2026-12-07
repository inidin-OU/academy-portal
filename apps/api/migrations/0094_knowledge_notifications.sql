alter table knowledge_sources
  add column notify_secret text,
  add column subscription_id text,
  add column subscription_expires_at timestamptz,
  add column notified_at timestamptz;
