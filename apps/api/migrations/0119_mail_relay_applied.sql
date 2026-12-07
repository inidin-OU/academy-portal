alter table platform_mail_relay
  add column applied_at  timestamptz,
  add column apply_error text;
