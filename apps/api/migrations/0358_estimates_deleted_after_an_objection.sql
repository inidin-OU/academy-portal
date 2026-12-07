-- backup before: mastery mastery_evidence

delete from mastery_evidence
where user_id in (select u.id from users u join person_rights r on r.account_id = u.account_id where r.profiling_objected_at is not null);

delete from mastery
where user_id in (select u.id from users u join person_rights r on r.account_id = u.account_id where r.profiling_objected_at is not null);
