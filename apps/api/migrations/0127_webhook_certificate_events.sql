create index webhook_deliveries_pending_subscription_idx
  on webhook_deliveries(subscription_id,next_attempt_at,id) where status='pending';

create function webhook_certificate_data(b badges) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'certificateId', b.id, 'personId', b.user_id, 'courseId', b.course_id,
    'recordId', b.training_record_id, 'issuedAt', b.issued_at,
    'validUntil', b.credential->>'validUntil', 'revokedAt', b.revoked_at,
    'teamId', (select q.team_id from training_records r join training_requirements q on q.id=r.requirement_id where r.id=b.training_record_id)
  )
$$;
revoke all on function webhook_certificate_data(badges) from public;
grant execute on function webhook_certificate_data(badges) to academy_app;

create or replace function webhook_badges() returns trigger language plpgsql as $$
begin
  if (tg_op = 'INSERT' and new.revoked_at is null) or (tg_op = 'UPDATE' and old.revoked_at is not null and new.revoked_at is null) then
    if new.training_record_id is null then
      perform webhook_emit(new.tenant_id, 'course.completed', 'courses/' || new.course_id || '/people/' || new.user_id,
        jsonb_build_object('courseId', new.course_id, 'personId', new.user_id, 'completedAt', new.issued_at));
    end if;
    perform webhook_emit(new.tenant_id, 'certificate.issued', 'certificates/' || new.id, webhook_certificate_data(new));
  elsif tg_op = 'UPDATE' and old.revoked_at is null and new.revoked_at is not null then
    if new.training_record_id is null then
      perform webhook_emit(new.tenant_id, 'course.completion_revoked', 'courses/' || new.course_id || '/people/' || new.user_id,
        jsonb_build_object('courseId', new.course_id, 'personId', new.user_id));
    end if;
    perform webhook_emit(new.tenant_id, 'certificate.revoked', 'certificates/' || new.id, webhook_certificate_data(new));
  end if;
  return null;
end
$$;
