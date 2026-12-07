-- deploy: expand

alter table support_tickets drop constraint support_tickets_category_check;
alter table support_tickets add constraint support_tickets_category_check
  check (category in ('question', 'problem', 'access', 'billing', 'content', 'other', 'report', 'server', 'complaint', 'privacy', 'data_request'));
