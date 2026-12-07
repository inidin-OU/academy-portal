alter table legal_documents drop constraint legal_documents_key_check;
alter table legal_documents add constraint legal_documents_key_check
  check (key in ('imprint', 'terms', 'sales', 'privacy', 'withdrawal', 'cookies', 'acceptableUse', 'disclaimer'));
