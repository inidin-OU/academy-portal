create or replace function remember_training_attendance() returns trigger language plpgsql as $$
begin
  if new.status = 'completed' and new.evidence_kind = 'course' then
    insert into training_attendance_evidence(tenant_id,record_id,booking_id)
      select new.tenant_id,new.id,p.attendance_booking_id from lo_progress p
      join learning_objects lo on lo.id=p.learning_object_id join course_modules m on m.id=lo.module_id
      join training_requirements q on q.id=new.requirement_id
      where p.user_id=new.user_id and p.status='completed' and p.attendance_booking_id is not null
        and (m.course_id=q.course_id or m.course_id in (
          select pc.course_id from program_blocks b join program_courses pc on pc.block_id=b.id where b.program_id=q.course_id))
      on conflict do nothing;
  end if;
  return new;
end $$;
insert into training_attendance_evidence(tenant_id,record_id,booking_id)
  select r.tenant_id,r.id,p.attendance_booking_id from training_records r
  join training_requirements q on q.id=r.requirement_id
  join program_blocks b on b.program_id=q.course_id join program_courses pc on pc.block_id=b.id
  join course_modules m on m.course_id=pc.course_id join learning_objects lo on lo.module_id=m.id
  join lo_progress p on p.learning_object_id=lo.id and p.user_id=r.user_id
  where r.status='completed' and r.evidence_kind='course' and p.status='completed' and p.attendance_booking_id is not null
  on conflict do nothing;
insert into badge_attendance_evidence(tenant_id,badge_id,booking_id)
  select e.tenant_id,g.id,e.booking_id from training_attendance_evidence e join badges g on g.training_record_id=e.record_id
  on conflict do nothing;
