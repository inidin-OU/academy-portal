alter table mastery add column staff_p_mastery real, add column staff_evidence_count int not null default 0;
update mastery m set staff_p_mastery = m.p_mastery, staff_evidence_count = m.evidence_count
where not exists (select 1 from mastery_evidence e where e.user_id = m.user_id and e.skill_id = m.skill_id and e.source = 'practice');
