alter table org_course_settings add column per_person_month int check (per_person_month between 1 and 100);
alter table course_orders alter column account_id drop not null;
alter table course_orders drop constraint course_orders_pay_check;
alter table course_orders add constraint course_orders_pay_check check (pay in ('points', 'money', 'organisation'));
alter table course_orders add constraint course_orders_account_check check (pay = 'organisation' or account_id is not null);
