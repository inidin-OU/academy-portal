create function webhook_invitation_accepted() returns trigger language plpgsql as $$
begin
  if old.joined_at is null and new.joined_at is not null and new.erased_at is null and not new.external then
    perform webhook_emit(new.tenant_id, 'invitation.accepted', 'people/' || new.id,
      jsonb_build_object('personId', new.id, 'joinedAt', new.joined_at), 'invitation.accepted:' || new.id);
  end if;
  return null;
end
$$;
create trigger webhook_invitation_accepted after update of joined_at on users for each row execute function webhook_invitation_accepted();
create function webhook_class_members() returns trigger language plpgsql as $$
begin
  perform webhook_emit(new.tenant_id, 'class.member_added', 'classes/' || new.class_id || '/people/' || new.user_id,
    jsonb_build_object('classId', new.class_id, 'personId', new.user_id, 'role', new.role));
  return null;
end
$$;
create trigger webhook_class_members after insert on class_members for each row execute function webhook_class_members();
create function webhook_program_enrollments() returns trigger language plpgsql as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active')
     and exists (select 1 from courses c where c.id = new.course_id and c.kind = 'program') then
    perform webhook_emit(new.tenant_id, 'program.assigned', 'programs/' || new.course_id || '/people/' || new.user_id,
      jsonb_build_object('programId', new.course_id, 'personId', new.user_id, 'classId', null, 'source', new.source, 'dueAt', new.due_at));
  end if;
  return null;
end
$$;
create trigger webhook_program_enrollments after insert or update of status on course_enrollments for each row execute function webhook_program_enrollments();

create function webhook_program_classes() returns trigger language plpgsql as $$
begin
  if exists (select 1 from courses c where c.id = new.course_id and c.kind = 'program') then
    perform webhook_emit(new.tenant_id, 'program.assigned', 'programs/' || new.course_id || '/classes/' || new.class_id,
      jsonb_build_object('programId', new.course_id, 'personId', null, 'classId', new.class_id, 'source', 'assigned', 'dueAt', new.due_at));
  end if;
  return null;
end
$$;
create trigger webhook_program_classes after insert on course_class_assignments for each row execute function webhook_program_classes();
