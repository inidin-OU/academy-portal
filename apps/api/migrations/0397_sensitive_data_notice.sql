alter table accounts add column sensitive_notice_at timestamptz;
alter table users add column sensitive_notice_at timestamptz;
